//! 獨立圖片標註與簡報美化視窗的後端狀態與指令。
//!
//! 流程:
//! - 從「截圖」或「剪貼」圖片啟動 `open_image_editor`,將原圖以 PNG 存入記憶體中的 `EditorState`
//! - 編輯器視窗(`?view=editor`)透過 `thumb://editor-<rev>` 讀取原尺寸無損圖片(無 CORS 限制)
//! - 標註與美化完成後,前端送出 PNG Base64 供「複製圖片(PNG+CF_DIB 保留透明通道)」、
//!   「快速存到截圖資料夾」或「另存圖片(PNG/JPEG)」使用。

use std::fs;
use std::io::Cursor;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use image::codecs::png::{CompressionType, FilterType, PngDecoder, PngEncoder};
use image::{ExtendedColorType, ImageDecoder, ImageEncoder, ImageFormat};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

use crate::clipboard::{self, SharedClips};
use crate::cliplogic::{self, LocalNow};
use crate::library::{self, SharedLibrary};
use crate::platform;
use crate::popup::{self, SharedPopup};

pub const EVENT_IMAGE_CHANGED: &str = "editor-image-changed";
/// 編修後送回的 PNG 大小上限(24 MB,足以容納 4K 截圖加外框陰影)
const MAX_EDITED_PNG_BYTES: usize = 24 * 1024 * 1024;
const PNG_MAGIC: &[u8; 8] = b"\x89PNG\r\n\x1a\n";

struct EditorImage {
    rev: u64,
    name: String,
    width: u32,
    height: u32,
    png: Arc<Vec<u8>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EditorImageInfo {
    pub rev: u64,
    pub name: String,
    pub width: u32,
    pub height: u32,
}

#[derive(Default)]
pub struct EditorState {
    current: Mutex<Option<EditorImage>>,
    next_rev: AtomicU64,
}

pub type SharedEditor = Arc<EditorState>;

impl EditorState {
    pub fn new() -> SharedEditor {
        Arc::new(Self { current: Mutex::new(None), next_rev: AtomicU64::new(1) })
    }

    pub fn set_image(&self, name: String, width: u32, height: u32, png: Arc<Vec<u8>>) -> EditorImageInfo {
        let rev = self.next_rev.fetch_add(1, Ordering::Relaxed);
        let info = EditorImageInfo { rev, name: name.clone(), width, height };
        *self.current.lock().unwrap() = Some(EditorImage { rev, name, width, height, png });
        info
    }

    pub fn current_info(&self) -> Option<EditorImageInfo> {
        self.current.lock().unwrap().as_ref().map(|im| EditorImageInfo {
            rev: im.rev,
            name: im.name.clone(),
            width: im.width,
            height: im.height,
        })
    }

    /// 供 thumb://editor-<rev> 協定讀取目前載入的原圖 PNG
    pub fn image_bytes(&self, rev: u64) -> Option<Arc<Vec<u8>>> {
        let cur = self.current.lock().unwrap();
        cur.as_ref().filter(|im| im.rev == rev).map(|im| im.png.clone())
    }
}

/// 編修後快速存到截圖資料夾的檔名主體:`edit_YYYYMMDD_HHMMSS`
pub fn edit_image_stem(now: LocalNow) -> String {
    format!(
        "edit_{:04}{:02}{:02}_{:02}{:02}{:02}",
        now.year, now.month, now.day, now.hour, now.minute, now.second
    )
}

fn b64_val(b: u8) -> Option<u8> {
    match b {
        b'A'..=b'Z' => Some(b - b'A'),
        b'a'..=b'z' => Some(b - b'a' + 26),
        b'0'..=b'9' => Some(b - b'0' + 52),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

/// 解碼前端送來的 PNG Base64(可帶 `data:image/png;base64,` 前綴),並驗證 PNG 檔頭與大小上限。
pub fn decode_png_base64(input: &str) -> Result<Vec<u8>, String> {
    let raw = input.trim();
    let payload = raw.strip_prefix("data:image/png;base64,").unwrap_or(raw);
    let clean: Vec<u8> = payload.bytes().filter(|b| !b.is_ascii_whitespace()).collect();
    if clean.is_empty() || clean.len() % 4 != 0 {
        return Err("圖片編碼格式錯誤".into());
    }
    let estimated = (clean.len() / 4) * 3;
    if estimated > MAX_EDITED_PNG_BYTES + 3 {
        return Err("圖片過大(上限 24 MB)".into());
    }
    let mut out = Vec::with_capacity(estimated);
    for (i, chunk) in clean.chunks_exact(4).enumerate() {
        let is_last = (i + 1) * 4 == clean.len();
        let a = b64_val(chunk[0]).ok_or("圖片編碼格式錯誤")?;
        let b = b64_val(chunk[1]).ok_or("圖片編碼格式錯誤")?;
        out.push((a << 2) | (b >> 4));
        if chunk[2] == b'=' {
            if !is_last || chunk[3] != b'=' {
                return Err("圖片編碼格式錯誤".into());
            }
            break;
        }
        let c = b64_val(chunk[2]).ok_or("圖片編碼格式錯誤")?;
        out.push((b << 4) | (c >> 2));
        if chunk[3] == b'=' {
            if !is_last {
                return Err("圖片編碼格式錯誤".into());
            }
            break;
        }
        let d = b64_val(chunk[3]).ok_or("圖片編碼格式錯誤")?;
        out.push((c << 6) | d);
    }
    if out.len() > MAX_EDITED_PNG_BYTES {
        return Err("圖片過大(上限 24 MB)".into());
    }
    if out.len() < PNG_MAGIC.len() || &out[..PNG_MAGIC.len()] != PNG_MAGIC {
        return Err("不是有效的 PNG 圖片".into());
    }
    Ok(out)
}

pub(crate) fn png_dimensions(png: &[u8]) -> Result<(u32, u32), String> {
    let decoder = PngDecoder::new(Cursor::new(png)).map_err(|e| format!("無法讀取 PNG 圖片:{e}"))?;
    let (w, h) = decoder.dimensions();
    if !cliplogic::valid_image_dims(w, h) {
        return Err("圖片尺寸超出處理上限".into());
    }
    Ok((w, h))
}

pub(crate) fn load_shot_as_png(path: &std::path::Path) -> Result<(u32, u32, Vec<u8>), String> {
    // 若原檔已是合法且大小合理的 PNG,直接沿用原始位元組免重編
    if let Ok(raw) = fs::read(path) {
        if raw.len() <= MAX_EDITED_PNG_BYTES && raw.starts_with(PNG_MAGIC) {
            if let Ok((w, h)) = png_dimensions(&raw) {
                return Ok((w, h, raw));
            }
        }
    }
    let img = image::open(path).map_err(|e| format!("無法讀取圖片:{e}"))?;
    let rgba = img.into_rgba8();
    let (w, h) = (rgba.width(), rgba.height());
    if !cliplogic::valid_image_dims(w, h) {
        return Err("圖片尺寸超出處理上限".into());
    }
    let mut out = Vec::new();
    PngEncoder::new_with_quality(&mut out, CompressionType::Fast, FilterType::Adaptive)
        .write_image(rgba.as_raw(), w, h, ExtendedColorType::Rgba8)
        .map_err(|e| format!("無法編碼圖片:{e}"))?;
    Ok((w, h, out))
}

/// 載入指定 PNG 至「圖片標註與簡報美化」視窗並顯示（供截圖、剪貼簿圖片與螢幕釘選浮窗共用）。
pub(crate) fn open_editor_with_png(
    app: &AppHandle,
    editor: &SharedEditor,
    name: String,
    width: u32,
    height: u32,
    png: Arc<Vec<u8>>,
) -> Result<(), String> {
    let info = editor.set_image(name, width, height, png);

    if let Some(w) = app.get_webview_window("editor") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        let _ = app.emit_to("editor", EVENT_IMAGE_CHANGED, info);
        return Ok(());
    }
    WebviewWindowBuilder::new(app, "editor", WebviewUrl::App("index.html?view=editor".into()))
        .title("圖片標註與簡報美化 — corner-shots")
        .inner_size(1040.0, 700.0)
        .min_inner_size(780.0, 520.0)
        .resizable(true)
        .maximizable(true)
        .center()
        .build()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// 從「截圖」或「剪貼簿圖片」開啟圖片標註與簡報美化視窗。
#[tauri::command]
pub async fn open_image_editor(
    app: AppHandle,
    lib: State<'_, SharedLibrary>,
    clips: State<'_, SharedClips>,
    popup: State<'_, SharedPopup>,
    editor: State<'_, SharedEditor>,
    source: String,
    id: String,
) -> Result<(), String> {
    let (name, width, height, png): (String, u32, u32, Arc<Vec<u8>>) = match source.as_str() {
        "shot" => {
            let path = lib.path_for(&id)?;
            let name = path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| "截圖".into());
            let (w, h, bytes) = tauri::async_runtime::spawn_blocking(move || load_shot_as_png(&path))
                .await
                .map_err(|e| e.to_string())??;
            (name, w, h, Arc::new(bytes))
        }
        "clip" => {
            let clip_id: u64 = id.parse().map_err(|_| "無效的圖片編號")?;
            let bytes = clips.image_bytes(clip_id, true).ok_or("找不到這張圖片,可能已被清除")?;
            let (w, h) = png_dimensions(&bytes)?;
            (format!("剪貼簿圖片 ({w}×{h})"), w, h, bytes)
        }
        _ => return Err("不支援的圖片來源".into()),
    };

    popup::hide(&app, popup.inner());
    let editor_arc = editor.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        open_editor_with_png(&app, &editor_arc, name, width, height, png)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn get_editor_image(editor: State<'_, SharedEditor>) -> Option<EditorImageInfo> {
    editor.current_info()
}

/// 複製編修後的圖片到剪貼簿(同時寫入 PNG 與 CF_DIB,在 PowerPoint / Google Slides 保留完整透明圓角與陰影)。
#[tauri::command]
pub async fn copy_edited_image(png_base64: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        let png = decode_png_base64(&png_base64)?;
        let _ = png_dimensions(&png)?;
        let rgba = image::load_from_memory_with_format(&png, ImageFormat::Png)
            .map_err(|e| format!("無法讀取圖片:{e}"))?
            .into_rgba8();
        platform::set_clipboard_png_and_dib(&png, rgba.width(), rgba.height(), rgba.as_raw())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 將編修後的圖片快速存為 PNG 到設定的截圖資料夾,回傳檔名。
#[tauri::command]
pub async fn save_edited_image_to_screenshots(
    app: AppHandle,
    lib: State<'_, SharedLibrary>,
    png_base64: String,
) -> Result<String, String> {
    let folder = lib.settings().folder;
    let stem = edit_image_stem(platform::local_now());
    let saved_name = tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        let png = decode_png_base64(&png_base64)?;
        let _ = png_dimensions(&png)?;
        if !folder.exists() {
            fs::create_dir_all(&folder).map_err(|e| format!("無法建立截圖資料夾:{e}"))?;
        }
        let dest = cliplogic::pick_unique_png_path(&folder, &stem, |p| p.exists())?;
        clipboard::write_image_atomic(&png, &dest)
    })
    .await
    .map_err(|e| e.to_string())??;
    let _ = app.emit(library::EVENT_CHANGED, ());
    Ok(saved_name)
}

/// 將編修後的圖片另存到使用者自選路徑(支援 PNG 無損與 JPEG 白底混合),回傳檔名。
#[tauri::command]
pub async fn save_edited_image_as(
    app: AppHandle,
    lib: State<'_, SharedLibrary>,
    png_base64: String,
    path: String,
) -> Result<String, String> {
    let dest = cliplogic::normalize_save_image_path(&path)?;
    let shots_folder = lib.settings().folder;
    let in_shots = dest.parent().map(|p| p == shots_folder).unwrap_or(false);
    let saved_name = tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        let png = decode_png_base64(&png_base64)?;
        let _ = png_dimensions(&png)?;
        clipboard::write_image_atomic(&png, &dest)
    })
    .await
    .map_err(|e| e.to_string())??;
    if in_shots {
        let _ = app.emit(library::EVENT_CHANGED, ());
    }
    Ok(saved_name)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tiny_png() -> Vec<u8> {
        let mut out = Vec::new();
        PngEncoder::new_with_quality(&mut out, CompressionType::Fast, FilterType::Adaptive)
            .write_image(&[255, 0, 0, 255], 1, 1, ExtendedColorType::Rgba8)
            .unwrap();
        out
    }

    fn b64_encode(bytes: &[u8]) -> String {
        const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut out = String::new();
        for chunk in bytes.chunks(3) {
            let b0 = chunk[0] as u32;
            let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
            let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
            let n = (b0 << 16) | (b1 << 8) | b2;
            out.push(TABLE[((n >> 18) & 63) as usize] as char);
            out.push(TABLE[((n >> 12) & 63) as usize] as char);
            out.push(if chunk.len() > 1 { TABLE[((n >> 6) & 63) as usize] as char } else { '=' });
            out.push(if chunk.len() > 2 { TABLE[(n & 63) as usize] as char } else { '=' });
        }
        out
    }

    #[test]
    fn decode_png_base64_accepts_data_url_and_raw_and_rejects_bad() {
        let png = tiny_png();
        let b64 = b64_encode(&png);
        assert_eq!(decode_png_base64(&b64).unwrap(), png);
        assert_eq!(decode_png_base64(&format!("data:image/png;base64,{b64}")).unwrap(), png);
        assert_eq!(png_dimensions(&png).unwrap(), (1, 1));

        // 非 PNG 檔頭
        assert!(decode_png_base64(&b64_encode(b"hello world!!")).is_err());
        // 格式錯誤
        assert!(decode_png_base64("abc").is_err());
        assert!(decode_png_base64("").is_err());
        assert!(decode_png_base64("@@@@").is_err());
    }

    #[test]
    fn edit_image_stem_formats_sortable_name() {
        let now = LocalNow { year: 2026, month: 12, day: 13, weekday: 0, hour: 8, minute: 9, second: 3 };
        assert_eq!(edit_image_stem(now), "edit_20261213_080903");
    }
}
