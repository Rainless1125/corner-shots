//! 剪貼簿歷史(文字與圖片):背景監看、只存在記憶體、點選後放回剪貼簿。
//! 使用者主動釘選的文字項目例外:會存到 data/pins.json,重開程式後仍保留。

use std::fs;
use std::io::Cursor;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use image::codecs::png::{CompressionType, FilterType, PngDecoder, PngEncoder};
use image::{DynamicImage, ExtendedColorType, ImageDecoder, ImageEncoder, ImageFormat, RgbaImage};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};

use crate::cliplogic::{self, ClipEntry, ClipImageData, ClipView, HistoryEntry, HistoryKind, PinError, PinVarsSettings};
use crate::filelogic::{self, FileEntry};
use crate::paths;
use crate::platform;

pub const EVENT_CHANGED: &str = "clipboard-changed";
const POLL: Duration = Duration::from_millis(400);
const CLIP_THUMB_EDGE: u32 = 320;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ClipboardSettings {
    pub enabled: bool,
    pub max_items: usize,
}

impl Default for ClipboardSettings {
    fn default() -> Self {
        Self { enabled: true, max_items: 50 }
    }
}

pub struct ClipHistory {
    settings: Mutex<ClipboardSettings>,
    pin_vars: Mutex<PinVarsSettings>,
    entries: Mutex<Vec<HistoryEntry>>,
    /// 釘選的項目:依釘選先後排列,存到 data/pins.json
    pins: Mutex<Vec<ClipEntry>>,
    /// 在檔案總管複製的檔案/資料夾(只存在記憶體)
    files: Mutex<Vec<FileEntry>>,
    /// 點選含動態變數的釘選項目後,一次性略過背景監看回寫進一般歷史
    suppressed_text: Mutex<Option<String>>,
    next_id: AtomicU64,
}

/// 給前端的檔案項目:附上檔名、所在資料夾,以及目前是否還存在
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileView {
    pub id: u64,
    pub path: String,
    pub name: String,
    pub dir: String,
    pub is_dir: bool,
    pub exists: bool,
    pub copied_ms: u64,
}

/// pins.json 的格式:只存文字與釘選時間(id 每次啟動重新配發)
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PinRecord {
    pub(crate) text: String,
    #[serde(default)]
    pub(crate) pinned_ms: u64,
}

fn pins_file() -> PathBuf {
    paths::data_dir().join("pins.json")
}

pub type SharedClips = Arc<ClipHistory>;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipList {
    pub enabled: bool,
    pub pins: Vec<ClipEntry>,
    pub items: Vec<ClipView>,
    pub pin_vars: PinVarsSettings,
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn encode_png_rgba(rgba: &[u8], w: u32, h: u32) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    PngEncoder::new_with_quality(&mut out, CompressionType::Fast, FilterType::Adaptive)
        .write_image(rgba, w, h, ExtendedColorType::Rgba8)
        .ok()?;
    Some(out)
}

fn make_clip_thumb(img: &DynamicImage) -> Option<Vec<u8>> {
    let thumb = img.thumbnail(CLIP_THUMB_EDGE, CLIP_THUMB_EDGE).into_rgba8();
    encode_png_rgba(thumb.as_raw(), thumb.width(), thumb.height())
}

enum CopyTarget {
    Text { text: String, is_pin: bool },
    Image { png: Arc<Vec<u8>> },
}

impl ClipHistory {
    pub fn new(settings: ClipboardSettings, pin_vars: PinVarsSettings) -> SharedClips {
        let me = Arc::new(Self {
            settings: Mutex::new(settings),
            pin_vars: Mutex::new(pin_vars),
            entries: Mutex::new(Vec::new()),
            pins: Mutex::new(Vec::new()),
            files: Mutex::new(Vec::new()),
            suppressed_text: Mutex::new(None),
            next_id: AtomicU64::new(1),
        });
        me.load_pins();
        me
    }

    fn next_id(&self) -> u64 {
        self.next_id.fetch_add(1, Ordering::Relaxed)
    }

    /// 讀取 pins.json;檔案不存在就是空的,損毀時改名保留為 .bad 並從空清單開始。
    fn load_pins(&self) {
        let path = pins_file();
        let Ok(text) = fs::read_to_string(&path) else { return };
        match serde_json::from_str::<Vec<PinRecord>>(&text) {
            Ok(records) => {
                let mut pins = self.pins.lock().unwrap();
                for r in records.into_iter().take(cliplogic::MAX_PINS) {
                    if cliplogic::should_record(&r.text) && !pins.iter().any(|p| p.text == r.text) {
                        pins.push(ClipEntry { id: self.next_id(), text: r.text, copied_ms: r.pinned_ms });
                    }
                }
            }
            Err(_) => {
                let _ = fs::rename(&path, path.with_extension("json.bad"));
            }
        }
    }

    /// 先寫暫存檔再取代,避免寫到一半造成檔案損毀。
    fn save_pins(&self) -> Result<(), String> {
        let records = self.export_pins();
        let path = pins_file();
        let tmp = path.with_extension("json.tmp");
        let text = serde_json::to_string_pretty(&records).map_err(|e| e.to_string())?;
        fs::write(&tmp, text).map_err(|e| format!("無法儲存釘選:{e}"))?;
        fs::rename(&tmp, &path).map_err(|e| format!("無法儲存釘選:{e}"))
    }

    /// 匯出目前全部釘選項目(供備份使用)
    pub(crate) fn export_pins(&self) -> Vec<PinRecord> {
        self.pins
            .lock()
            .unwrap()
            .iter()
            .map(|p| PinRecord { text: p.text.clone(), pinned_ms: p.copied_ms })
            .collect()
    }

    /// 匯入備份時整批取代釘選清單(去重、濾除無效項目、同步寫入 pins.json 並清理歷史中的重複文字)
    pub(crate) fn replace_pins(&self, records: Vec<PinRecord>) -> Result<usize, String> {
        let count = {
            // 維持「歷史 → 釘選」的鎖定順序避免死結
            let mut entries = self.entries.lock().unwrap();
            let mut pins = self.pins.lock().unwrap();
            pins.clear();
            for r in records.into_iter().take(cliplogic::MAX_PINS) {
                if cliplogic::should_record(&r.text) && !pins.iter().any(|p| p.text == r.text) {
                    let ts = if r.pinned_ms > 0 { r.pinned_ms } else { now_ms() };
                    pins.push(ClipEntry { id: self.next_id(), text: r.text, copied_ms: ts });
                }
            }
            entries.retain(|e| match &e.kind {
                HistoryKind::Text(t) => !pins.iter().any(|p| p.text == *t),
                HistoryKind::Image(_) => true,
            });
            pins.len()
        };
        self.save_pins()?;
        Ok(count)
    }

    pub fn settings(&self) -> ClipboardSettings {
        self.settings.lock().unwrap().clone()
    }

    pub fn pin_vars(&self) -> PinVarsSettings {
        self.pin_vars.lock().unwrap().clone()
    }

    pub fn set_pin_vars(&self, vars: PinVarsSettings) {
        *self.pin_vars.lock().unwrap() = vars;
    }

    /// 套用新設定;關閉時一併清空一般歷史(釘選保留),上限變小時立即裁切。
    pub fn set_settings(&self, s: ClipboardSettings) {
        {
            let mut e = self.entries.lock().unwrap();
            if !s.enabled {
                e.clear();
            } else {
                e.truncate(s.max_items);
            }
        }
        {
            let mut f = self.files.lock().unwrap();
            if !s.enabled {
                f.clear();
            } else {
                f.truncate(s.max_items);
            }
        }
        *self.settings.lock().unwrap() = s;
    }

    fn push(&self, text: String) -> bool {
        if let Some(sup) = self.suppressed_text.lock().unwrap().take() {
            if sup == text {
                return false;
            }
        }
        let max = self.settings().max_items;
        let id = self.next_id();
        // 鎖定順序一律「歷史 → 釘選」,與 pin_clip / unpin_clip / find 一致,避免死結
        let mut entries = self.entries.lock().unwrap();
        let pins = self.pins.lock().unwrap();
        cliplogic::push(&mut entries, &pins, text, id, now_ms(), max)
    }

    /// 檢查相同雜湊圖片是否已在歷史中:若已是最新回傳 Some(false);若是舊圖直接復用並移到最前。
    fn try_reuse_image(&self, hash: u64) -> Option<bool> {
        let max = self.settings().max_items;
        let mut entries = self.entries.lock().unwrap();
        if matches!(entries.first().map(|e| &e.kind), Some(HistoryKind::Image(im)) if im.hash == hash) {
            return Some(false);
        }
        let existing = entries.iter().find_map(|e| match &e.kind {
            HistoryKind::Image(im) if im.hash == hash => Some(im.clone()),
            _ => None,
        })?;
        let id = self.next_id();
        Some(cliplogic::push_image(&mut entries, existing, id, now_ms(), max))
    }

    fn push_image_png(&self, png: Vec<u8>) -> bool {
        if png.is_empty() || png.len() > cliplogic::MAX_IMAGE_PNG_BYTES {
            return false;
        }
        let Ok(decoder) = PngDecoder::new(Cursor::new(&png)) else { return false };
        let (w, h) = decoder.dimensions();
        if !cliplogic::valid_image_dims(w, h) {
            return false;
        }
        let Ok(dyn_img) = DynamicImage::from_decoder(decoder) else { return false };
        let rgba = dyn_img.into_rgba8();
        let hash = cliplogic::hash_rgba(w, h, rgba.as_raw());
        if let Some(changed) = self.try_reuse_image(hash) {
            return changed;
        }
        let Some(thumb) = make_clip_thumb(&DynamicImage::ImageRgba8(rgba)) else { return false };
        let img = ClipImageData { width: w, height: h, hash, png: Arc::new(png), thumb: Arc::new(thumb) };
        let max = self.settings().max_items;
        let id = self.next_id();
        let mut entries = self.entries.lock().unwrap();
        cliplogic::push_image(&mut entries, img, id, now_ms(), max)
    }

    fn push_image_rgba(&self, width: u32, height: u32, rgba: Vec<u8>) -> bool {
        let expected = (width as usize).saturating_mul(height as usize).saturating_mul(4);
        if !cliplogic::valid_image_dims(width, height) || rgba.len() != expected {
            return false;
        }
        let hash = cliplogic::hash_rgba(width, height, &rgba);
        if let Some(changed) = self.try_reuse_image(hash) {
            return changed;
        }
        let Some(png) = encode_png_rgba(&rgba, width, height) else { return false };
        if png.len() > cliplogic::MAX_IMAGE_PNG_BYTES {
            return false;
        }
        let Some(buf) = RgbaImage::from_raw(width, height, rgba) else { return false };
        let Some(thumb) = make_clip_thumb(&DynamicImage::ImageRgba8(buf)) else { return false };
        let img = ClipImageData { width, height, hash, png: Arc::new(png), thumb: Arc::new(thumb) };
        let max = self.settings().max_items;
        let id = self.next_id();
        let mut entries = self.entries.lock().unwrap();
        cliplogic::push_image(&mut entries, img, id, now_ms(), max)
    }

    /// 供 thumb://clip-<id> 協定讀取記憶體中的縮圖或原圖 PNG
    pub fn image_bytes(&self, id: u64, large: bool) -> Option<Arc<Vec<u8>>> {
        let entries = self.entries.lock().unwrap();
        entries.iter().find_map(|e| match &e.kind {
            HistoryKind::Image(im) if e.id == id => Some(if large { im.png.clone() } else { im.thumb.clone() }),
            _ => None,
        })
    }

    fn push_files(&self, paths: Vec<String>) -> bool {
        let max = self.settings().max_items;
        let mut files = self.files.lock().unwrap();
        filelogic::push_files(&mut files, paths, || self.next_id(), now_ms(), max)
    }

    /// 依 id 取得仍存在的檔案路徑(保持傳入的順序)
    fn existing_paths(&self, ids: &[u64]) -> Vec<String> {
        let files = self.files.lock().unwrap();
        ids.iter()
            .filter_map(|id| files.iter().find(|f| f.id == *id))
            .map(|f| f.path.clone())
            .filter(|p| std::path::Path::new(p).exists())
            .collect()
    }

    /// 在一般歷史與釘選中尋找要放回剪貼簿的內容
    fn find(&self, id: u64) -> Option<CopyTarget> {
        if let Some(target) = self.entries.lock().unwrap().iter().find(|e| e.id == id).map(|e| match &e.kind {
            HistoryKind::Text(t) => CopyTarget::Text { text: t.clone(), is_pin: false },
            HistoryKind::Image(im) => CopyTarget::Image { png: im.png.clone() },
        }) {
            return Some(target);
        }
        self.pins
            .lock()
            .unwrap()
            .iter()
            .find(|e| e.id == id)
            .map(|e| CopyTarget::Text { text: e.text.clone(), is_pin: true })
    }
}

/// 背景監看剪貼簿序號,變了才讀內容。
pub fn spawn_watcher(app: AppHandle, clips: SharedClips) {
    thread::Builder::new()
        .name("clipboard-watch".into())
        .spawn(move || {
            let mut last_seq = platform::clipboard_sequence();
            loop {
                thread::sleep(POLL);
                let seq = platform::clipboard_sequence();
                if seq == last_seq {
                    continue;
                }
                if !clips.settings().enabled {
                    last_seq = seq;
                    continue;
                }
                match platform::read_clipboard() {
                    // 剪貼簿正被其他程式占用:下一輪再讀
                    platform::ClipRead::Busy => continue,
                    platform::ClipRead::Skip => last_seq = seq,
                    platform::ClipRead::Text(t) => {
                        last_seq = seq;
                        if clips.push(t) {
                            let _ = app.emit(EVENT_CHANGED, ());
                        }
                    }
                    platform::ClipRead::Files(paths) => {
                        last_seq = seq;
                        if clips.push_files(paths) {
                            let _ = app.emit(EVENT_CHANGED, ());
                        }
                    }
                    platform::ClipRead::ImagePng(png) => {
                        last_seq = seq;
                        if clips.push_image_png(png) {
                            let _ = app.emit(EVENT_CHANGED, ());
                        }
                    }
                    platform::ClipRead::ImageRgba { width, height, rgba } => {
                        last_seq = seq;
                        if clips.push_image_rgba(width, height, rgba) {
                            let _ = app.emit(EVENT_CHANGED, ());
                        }
                    }
                }
            }
        })
        .expect("無法啟動 clipboard-watch 執行緒");
}

#[tauri::command]
pub fn list_clipboard(clips: State<'_, SharedClips>) -> ClipList {
    // 分開取得、各自立即釋放,不同時持有兩個鎖
    let items = clips.entries.lock().unwrap().iter().map(HistoryEntry::to_view).collect();
    let pins = clips.pins.lock().unwrap().clone();
    ClipList { enabled: clips.settings().enabled, pins, items, pin_vars: clips.pin_vars() }
}

/// 把歷史或釘選中的一筆放回剪貼簿(文字或圖片)。釘選項目若含動態或自訂變數,會於複製當下展開。
#[tauri::command]
pub async fn copy_clip(clips: State<'_, SharedClips>, id: u64) -> Result<(), String> {
    match clips.find(id).ok_or("找不到這筆內容")? {
        CopyTarget::Text { text: raw, is_pin } => {
            let text = if is_pin {
                let vars = clips.pin_vars();
                cliplogic::expand_pin_vars(&raw, platform::local_now(), &vars)
            } else {
                raw.clone()
            };
            if is_pin && text.trim().is_empty() {
                return Err("變數展開後為空白,請先到設定填寫自訂變數".into());
            }
            let expanded_changed = is_pin && text != raw;
            if expanded_changed {
                *clips.suppressed_text.lock().unwrap() = Some(text.clone());
            }
            let res = tauri::async_runtime::spawn_blocking(move || {
                crate::actions::with_clipboard(|c| c.set_text(text.clone()))
            })
            .await
            .map_err(|e| e.to_string())?;
            if res.is_err() && expanded_changed {
                *clips.suppressed_text.lock().unwrap() = None;
            }
            res
        }
        CopyTarget::Image { png } => tauri::async_runtime::spawn_blocking(move || {
            let rgba = image::load_from_memory_with_format(&png, ImageFormat::Png)
                .map_err(|e| format!("無法讀取圖片:{e}"))?
                .into_rgba8();
            let (w, h) = (rgba.width() as usize, rgba.height() as usize);
            let bytes = rgba.into_raw();
            crate::actions::with_clipboard(|c| {
                c.set_image(arboard::ImageData { width: w, height: h, bytes: std::borrow::Cow::Borrowed(&bytes) })
            })
        })
        .await
        .map_err(|e| e.to_string())?,
    }
}

/// 刪除一筆(一般歷史或釘選皆可;刪除釘選會同步更新 pins.json)。
#[tauri::command]
pub fn remove_clip(app: AppHandle, clips: State<'_, SharedClips>, id: u64) -> Result<(), String> {
    clips.entries.lock().unwrap().retain(|e| e.id != id);
    let was_pinned = {
        let mut pins = clips.pins.lock().unwrap();
        let before = pins.len();
        pins.retain(|e| e.id != id);
        pins.len() != before
    };
    let _ = app.emit(EVENT_CHANGED, ());
    if was_pinned {
        clips.save_pins()?;
    }
    Ok(())
}

/// 清除一般歷史;釘選的項目不受影響。
#[tauri::command]
pub fn clear_clips(app: AppHandle, clips: State<'_, SharedClips>) {
    clips.entries.lock().unwrap().clear();
    let _ = app.emit(EVENT_CHANGED, ());
}

#[tauri::command]
pub fn pin_clip(app: AppHandle, clips: State<'_, SharedClips>, id: u64) -> Result<(), String> {
    {
        let mut entries = clips.entries.lock().unwrap();
        let mut pins = clips.pins.lock().unwrap();
        cliplogic::pin(&mut entries, &mut pins, id, now_ms()).map_err(|e| match e {
            PinError::Full => format!("釘選最多 {} 筆", cliplogic::MAX_PINS),
            PinError::NotFound => "找不到這筆內容".to_string(),
        })?;
    }
    let _ = app.emit(EVENT_CHANGED, ());
    clips.save_pins()
}

#[tauri::command]
pub fn unpin_clip(app: AppHandle, clips: State<'_, SharedClips>, id: u64) -> Result<(), String> {
    {
        // 剪貼簿記錄關閉時,取消釘選的內容不放回歷史(上限視為 0)
        let s = clips.settings();
        let max = if s.enabled { s.max_items } else { 0 };
        let mut entries = clips.entries.lock().unwrap();
        let mut pins = clips.pins.lock().unwrap();
        cliplogic::unpin(&mut entries, &mut pins, id, now_ms(), max).map_err(|_| "找不到這筆內容".to_string())?;
    }
    let _ = app.emit(EVENT_CHANGED, ());
    clips.save_pins()
}

fn pin_edit_err(e: cliplogic::PinEditError) -> String {
    match e {
        cliplogic::PinEditError::Empty => "請輸入內容".into(),
        cliplogic::PinEditError::TooLong => "內容過長,無法釘選".into(),
        cliplogic::PinEditError::Duplicate => "這段文字已經在釘選裡了".into(),
        cliplogic::PinEditError::Full => format!("釘選最多 {} 筆", cliplogic::MAX_PINS),
        cliplogic::PinEditError::NotFound => "找不到這筆釘選".into(),
    }
}

/// 在「釘選」分頁手動新增一筆常用文字並存到 data/pins.json。
#[tauri::command]
pub fn add_pin(app: AppHandle, clips: State<'_, SharedClips>, text: String) -> Result<(), String> {
    {
        let id = clips.next_id();
        let mut entries = clips.entries.lock().unwrap();
        let mut pins = clips.pins.lock().unwrap();
        cliplogic::add_pin(&mut entries, &mut pins, text, id, now_ms()).map_err(pin_edit_err)?;
    }
    let _ = app.emit(EVENT_CHANGED, ());
    clips.save_pins()
}

/// 在「釘選」分頁編輯既有常用文字並存到 data/pins.json。
#[tauri::command]
pub fn update_pin(app: AppHandle, clips: State<'_, SharedClips>, id: u64, text: String) -> Result<(), String> {
    {
        let mut entries = clips.entries.lock().unwrap();
        let mut pins = clips.pins.lock().unwrap();
        cliplogic::update_pin(&mut entries, &mut pins, id, text, now_ms()).map_err(pin_edit_err)?;
    }
    let _ = app.emit(EVENT_CHANGED, ());
    clips.save_pins()
}

// ---------------- 檔案分頁 ----------------

#[tauri::command]
pub fn list_files(clips: State<'_, SharedClips>) -> Vec<FileView> {
    let files = clips.files.lock().unwrap().clone();
    files
        .into_iter()
        .map(|f| {
            let meta = fs::metadata(&f.path).ok();
            FileView {
                id: f.id,
                name: filelogic::file_name(&f.path).to_string(),
                dir: filelogic::parent_dir(&f.path).to_string(),
                is_dir: meta.as_ref().map(|m| m.is_dir()).unwrap_or(false),
                exists: meta.is_some(),
                copied_ms: f.copied_ms,
                path: f.path,
            }
        })
        .collect()
}

/// 把選取的檔案放到剪貼簿,之後到目標資料夾按 Ctrl+V 一次貼上(一律為複製,不搬移)。
/// 回傳實際放入的數量(已不存在的檔案會略過)。
#[tauri::command]
pub fn copy_files(app: AppHandle, clips: State<'_, SharedClips>, ids: Vec<u64>) -> Result<usize, String> {
    let paths = clips.existing_paths(&ids);
    if paths.is_empty() {
        return Err("選取的檔案都已不存在".into());
    }
    #[cfg(windows)]
    {
        use tauri::Manager;
        let owner = app
            .get_webview_window("main")
            .and_then(|w| w.hwnd().ok())
            .map(|h| h.0 as windows_sys::Win32::Foundation::HWND)
            .unwrap_or(std::ptr::null_mut());
        platform::set_clipboard_files(owner, &paths)?;
    }
    #[cfg(not(windows))]
    {
        let _ = &app;
        platform::set_clipboard_files(0, &paths)?;
    }
    Ok(paths.len())
}

#[tauri::command]
pub fn remove_file_entry(app: AppHandle, clips: State<'_, SharedClips>, id: u64) {
    clips.files.lock().unwrap().retain(|f| f.id != id);
    let _ = app.emit(EVENT_CHANGED, ());
}

#[tauri::command]
pub fn clear_files(app: AppHandle, clips: State<'_, SharedClips>) {
    clips.files.lock().unwrap().clear();
    let _ = app.emit(EVENT_CHANGED, ());
}

/// 供拖曳使用:依 id 取得仍存在的路徑
pub fn drag_paths(clips: &SharedClips, ids: &[u64]) -> Vec<String> {
    clips.existing_paths(ids)
}

/// 依 id 取得檔案分頁中的路徑(不檢查是否存在)
fn file_path_of(clips: &SharedClips, id: u64) -> Result<String, String> {
    clips.files.lock().unwrap().iter().find(|f| f.id == id).map(|f| f.path.clone()).ok_or_else(|| "找不到這個項目".to_string())
}

/// 檔案分頁右鍵:開啟檔案位置(在檔案總管中選取),並收起彈出視窗。
#[tauri::command]
pub fn reveal_file_entry(
    app: AppHandle,
    clips: State<'_, SharedClips>,
    popup: State<'_, crate::popup::SharedPopup>,
    id: u64,
) -> Result<(), String> {
    let path = file_path_of(clips.inner(), id)?;
    platform::reveal_in_explorer(&path)?;
    crate::popup::hide(&app, popup.inner());
    Ok(())
}

/// 檔案分頁右鍵:用預設程式開啟檔案,或直接打開資料夾,並收起彈出視窗。
#[tauri::command]
pub fn open_file_entry(
    app: AppHandle,
    clips: State<'_, SharedClips>,
    popup: State<'_, crate::popup::SharedPopup>,
    id: u64,
) -> Result<(), String> {
    let path = file_path_of(clips.inner(), id)?;
    platform::shell_open(&path)?;
    crate::popup::hide(&app, popup.inner());
    Ok(())
}

/// 釘選分頁拖曳排序後,依新的 id 順序儲存。
#[tauri::command]
pub fn reorder_pins(app: AppHandle, clips: State<'_, SharedClips>, ids: Vec<u64>) -> Result<(), String> {
    let changed = crate::order::apply_order(&mut clips.pins.lock().unwrap(), &ids, |p| p.id);
    if !changed {
        return Ok(());
    }
    let _ = app.emit(EVENT_CHANGED, ());
    clips.save_pins()
}

/// 以暫存檔原子寫入圖片(PNG 原樣無損寫出;若目標副檔名為 .jpg/.jpeg 則轉存高品質 JPEG)。
/// 使用 `.tmp` 副檔名可避免截圖資料夾監看器在寫入中途讀取到不完整的圖片檔。
fn write_image_atomic(png: &[u8], dest: &std::path::Path) -> Result<String, String> {
    let parent = dest
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .ok_or_else(|| "無效的儲存路徑".to_string())?;
    if !parent.exists() {
        return Err("指定的資料夾不存在".into());
    }
    let tmp = parent.join(format!(".corner-shots-{}-{}.tmp", std::process::id(), now_ms()));
    let write_res = if cliplogic::is_jpeg_path(dest) {
        let rgba = image::load_from_memory_with_format(png, ImageFormat::Png)
            .map_err(|e| format!("無法讀取圖片:{e}"))?
            .into_rgba8();
        // JPEG 不支援透明通道:以白底混合半透明像素,避免透明圖存成 JPEG 後背景變全黑
        let mut rgb = image::RgbImage::new(rgba.width(), rgba.height());
        for (dst, src) in rgb.pixels_mut().zip(rgba.pixels()) {
            let a = src[3] as u16;
            let inv = 255 - a;
            dst[0] = ((src[0] as u16 * a + 255 * inv + 127) / 255) as u8;
            dst[1] = ((src[1] as u16 * a + 255 * inv + 127) / 255) as u8;
            dst[2] = ((src[2] as u16 * a + 255 * inv + 127) / 255) as u8;
        }
        let mut buf = Vec::new();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut buf, 92)
            .encode_image(&rgb)
            .map_err(|e| format!("無法編碼 JPEG 圖片:{e}"))?;
        fs::write(&tmp, &buf).map_err(|e| format!("無法寫入圖片:{e}"))
    } else {
        fs::write(&tmp, png).map_err(|e| format!("無法寫入圖片:{e}"))
    };
    if let Err(e) = write_res {
        let _ = fs::remove_file(&tmp);
        return Err(e);
    }
    if let Err(e) = fs::rename(&tmp, dest) {
        let _ = fs::remove_file(&tmp);
        return Err(format!("無法儲存圖片:{e}"));
    }
    Ok(dest
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| dest.to_string_lossy().into_owned()))
}

/// 將剪貼簿記憶體中的圖片快速保存為 PNG 到目前設定的截圖資料夾,回傳儲存後的檔名。
#[tauri::command]
pub async fn save_clip_image_to_screenshots(
    app: AppHandle,
    clips: State<'_, SharedClips>,
    lib: State<'_, crate::library::SharedLibrary>,
    id: u64,
) -> Result<String, String> {
    let png = clips.image_bytes(id, true).ok_or("找不到這張圖片,可能已被清除")?;
    let folder = lib.settings().folder;
    let stem = cliplogic::clip_image_stem(platform::local_now());
    let saved_name = tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        if !folder.exists() {
            fs::create_dir_all(&folder).map_err(|e| format!("無法建立截圖資料夾:{e}"))?;
        }
        let dest = cliplogic::pick_unique_png_path(&folder, &stem, |p| p.exists())?;
        write_image_atomic(&png, &dest)
    })
    .await
    .map_err(|e| e.to_string())??;
    let _ = app.emit(crate::library::EVENT_CHANGED, ());
    Ok(saved_name)
}

/// 將剪貼簿記憶體中的圖片另存到使用者透過對話框選取的自訂路徑(支援 PNG 與 JPEG),回傳儲存後的檔名。
#[tauri::command]
pub async fn save_clip_image_as(
    app: AppHandle,
    clips: State<'_, SharedClips>,
    lib: State<'_, crate::library::SharedLibrary>,
    id: u64,
    path: String,
) -> Result<String, String> {
    let png = clips.image_bytes(id, true).ok_or("找不到這張圖片,可能已被清除")?;
    let dest = cliplogic::normalize_save_image_path(&path)?;
    let shots_folder = lib.settings().folder;
    let in_shots = dest.parent().map(|p| p == shots_folder).unwrap_or(false);
    let saved_name = tauri::async_runtime::spawn_blocking(move || write_image_atomic(&png, &dest))
        .await
        .map_err(|e| e.to_string())??;
    if in_shots {
        let _ = app.emit(crate::library::EVENT_CHANGED, ());
    }
    Ok(saved_name)
}
