//! 「圖片釘選到螢幕最上層」浮窗管理與指令。
//!
//! 流程:
//! - 可從「截圖」右鍵、「剪貼」圖片懸浮鈕／右鍵、或「圖片標註視窗」底部直接呼叫 `pin_image` / `pin_edited_image`
//! - 將無損 PNG 暫存於記憶體中的 `PinStore`，並建立無邊框永遠置頂的 `pin-<id>` 浮窗（`?view=pin&id=<id>`）
//! - 浮窗透過 `thumb://pin-<id>` 讀取無損 PNG，支援拖曳移動、滾輪縮放、Ctrl+滾輪調透明度、雙擊／Esc 關閉、
//!   右鍵複製或再送進圖片標註視窗
//! - 浮窗關閉時由 `WindowEvent::Destroyed` 自動釋放記憶體中的 PNG 位元組。

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use image::ImageFormat;
use serde::Serialize;
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

use crate::clipboard::SharedClips;
use crate::editor::{self, SharedEditor};
use crate::geometry::Rect;
use crate::library::SharedLibrary;
use crate::pinlogic;
use crate::platform;
use crate::popup::{self, SharedPopup};

/// 同時允許開啟的螢幕釘選浮窗上限，避免誤點過多佔用過多記憶體
pub const MAX_PIN_WINDOWS: usize = 12;

struct PinEntry {
    id: u64,
    name: String,
    width: u32,
    height: u32,
    base_w: f64,
    base_h: f64,
    initial_zoom: f64,
    png: Arc<Vec<u8>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PinImageInfo {
    pub id: u64,
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub base_width: f64,
    pub base_height: f64,
    pub initial_zoom: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PinResizeResult {
    pub width: f64,
    pub height: f64,
    pub zoom: f64,
}

pub struct PinStore {
    entries: Mutex<HashMap<u64, PinEntry>>,
    next_id: AtomicU64,
}

pub type SharedPins = Arc<PinStore>;

impl PinStore {
    pub fn new() -> SharedPins {
        Arc::new(Self {
            entries: Mutex::new(HashMap::new()),
            next_id: AtomicU64::new(1),
        })
    }

    pub fn count(&self) -> usize {
        self.entries.lock().unwrap().len()
    }

    pub fn insert(
        &self,
        name: String,
        width: u32,
        height: u32,
        base_w: f64,
        base_h: f64,
        initial_zoom: f64,
        png: Arc<Vec<u8>>,
    ) -> Result<PinImageInfo, String> {
        let mut map = self.entries.lock().unwrap();
        if map.len() >= MAX_PIN_WINDOWS {
            return Err(format!("最多同時釘選 {MAX_PIN_WINDOWS} 張圖片，請先關閉部分浮窗"));
        }
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let info = PinImageInfo {
            id,
            name: name.clone(),
            width,
            height,
            base_width: base_w,
            base_height: base_h,
            initial_zoom,
        };
        map.insert(
            id,
            PinEntry { id, name, width, height, base_w, base_h, initial_zoom, png },
        );
        Ok(info)
    }

    pub fn get_info(&self, id: u64) -> Option<PinImageInfo> {
        self.entries.lock().unwrap().get(&id).map(|e| PinImageInfo {
            id: e.id,
            name: e.name.clone(),
            width: e.width,
            height: e.height,
            base_width: e.base_w,
            base_height: e.base_h,
            initial_zoom: e.initial_zoom,
        })
    }

    pub fn image_bytes(&self, id: u64) -> Option<Arc<Vec<u8>>> {
        self.entries.lock().unwrap().get(&id).map(|e| e.png.clone())
    }

    pub fn entry_for_editor(&self, id: u64) -> Option<(String, u32, u32, Arc<Vec<u8>>)> {
        self.entries
            .lock()
            .unwrap()
            .get(&id)
            .map(|e| (e.name.clone(), e.width, e.height, e.png.clone()))
    }

    pub fn remove(&self, id: u64) {
        self.entries.lock().unwrap().remove(&id);
    }

    pub fn all_ids(&self) -> Vec<u64> {
        self.entries.lock().unwrap().keys().copied().collect()
    }
}

fn pin_label(id: u64) -> String {
    format!("pin-{id}")
}

fn current_work_and_scale(win: Option<&WebviewWindow>) -> (Rect, f64) {
    if let Some(w) = win {
        if let Ok(Some(mon)) = w.current_monitor() {
            let wa = mon.work_area();
            let rect = Rect {
                left: wa.position.x,
                top: wa.position.y,
                right: wa.position.x + wa.size.width as i32,
                bottom: wa.position.y + wa.size.height as i32,
            };
            return (rect, mon.scale_factor());
        }
    }
    if let Some(c) = platform::cursor_info() {
        return (c.work_area, c.scale);
    }
    (Rect { left: 0, top: 0, right: 1920, bottom: 1040 }, 1.0)
}

fn spawn_pin_window(
    app: &AppHandle,
    pins: &SharedPins,
    name: String,
    width: u32,
    height: u32,
    png: Arc<Vec<u8>>,
) -> Result<u64, String> {
    let (work, scale) = current_work_and_scale(None);
    let geom = pinlogic::initial_pin_geometry(width, height, work, scale);
    let cascade = pins.count();
    let (px, py) = pinlogic::place_pin_initial(geom.width, geom.height, work, scale, cascade);
    let info = pins.insert(name.clone(), width, height, geom.base_w, geom.base_h, geom.zoom, png)?;
    let id = info.id;
    let label = pin_label(id);
    let url = format!("index.html?view=pin&id={id}");

    let builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::App(url.into()))
        .title(format!("釘選 — {name}"))
        .inner_size(geom.width, geom.height)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        // 與主浮窗一致關閉原生陰影，避免 Win10/11 透明無邊框視窗出現白邊或半透明時外框殘影
        .shadow(false)
        .visible(false);

    let win = match builder.build() {
        Ok(w) => w,
        Err(e) => {
            pins.remove(id);
            return Err(format!("無法建立釘選視窗:{e}"));
        }
    };

    // 浮窗銷毀時立即釋放記憶體中的 PNG
    let pins_cleanup = pins.clone();
    win.on_window_event(move |ev| {
        if matches!(ev, WindowEvent::Destroyed) {
            pins_cleanup.remove(id);
        }
    });

    // 以實體像素定位與設定大小，避免多螢幕混用不同 DPI 時偏移或縮放誤差
    let pw = (geom.width * scale).round().max(1.0) as u32;
    let ph = (geom.height * scale).round().max(1.0) as u32;
    let pos = PhysicalPosition::new(px, py);
    let size = PhysicalSize::new(pw, ph);
    let _ = win.set_position(pos);
    let _ = win.set_size(size);
    let _ = win.set_position(pos);

    #[cfg(windows)]
    if let Ok(hwnd) = win.hwnd() {
        platform::round_corners(hwnd.0 as _);
    }

    let _ = win.show();
    let _ = win.set_focus();
    Ok(id)
}

/// 從「截圖」或「剪貼簿圖片」釘選到螢幕最上層。
#[tauri::command]
pub async fn pin_image(
    app: AppHandle,
    lib: State<'_, SharedLibrary>,
    clips: State<'_, SharedClips>,
    popup: State<'_, SharedPopup>,
    pins: State<'_, SharedPins>,
    source: String,
    id: String,
) -> Result<u64, String> {
    let (name, width, height, png): (String, u32, u32, Arc<Vec<u8>>) = match source.as_str() {
        "shot" => {
            let path = lib.path_for(&id)?;
            let name = path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| "截圖".into());
            let (w, h, bytes) = tauri::async_runtime::spawn_blocking(move || editor::load_shot_as_png(&path))
                .await
                .map_err(|e| e.to_string())??;
            (name, w, h, Arc::new(bytes))
        }
        "clip" => {
            let clip_id: u64 = id.parse().map_err(|_| "無效的圖片編號")?;
            let bytes = clips.image_bytes(clip_id, true).ok_or("找不到這張圖片,可能已被清除")?;
            let (w, h) = editor::png_dimensions(&bytes)?;
            (format!("剪貼簿圖片 ({w}×{h})"), w, h, bytes)
        }
        _ => return Err("不支援的圖片來源".into()),
    };

    popup::hide(&app, popup.inner());
    let pins_arc = pins.inner().clone();
    tauri::async_runtime::spawn_blocking(move || spawn_pin_window(&app, &pins_arc, name, width, height, png))
        .await
        .map_err(|e| e.to_string())?
}

/// 從「圖片標註與簡報美化」視窗直接將目前成品釘選到螢幕最上層。
#[tauri::command]
pub async fn pin_edited_image(
    app: AppHandle,
    pins: State<'_, SharedPins>,
    png_base64: String,
    name: Option<String>,
) -> Result<u64, String> {
    let (width, height, png) = tauri::async_runtime::spawn_blocking(move || -> Result<(u32, u32, Vec<u8>), String> {
        let bytes = editor::decode_png_base64(&png_base64)?;
        let (w, h) = editor::png_dimensions(&bytes)?;
        Ok((w, h, bytes))
    })
    .await
    .map_err(|e| e.to_string())??;

    let label_name = name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("標註圖片 ({width}×{height})"));

    let pins_arc = pins.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        spawn_pin_window(&app, &pins_arc, label_name, width, height, Arc::new(png))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn get_pin_image(pins: State<'_, SharedPins>, id: u64) -> Option<PinImageInfo> {
    pins.get_info(id)
}

/// 開始以原生方式拖曳釘選浮窗（async 避免在 WebView2 同步回呼內進入系統拖曳迴圈）。
#[tauri::command]
pub async fn pin_start_drag(window: WebviewWindow) -> Result<(), String> {
    window.start_dragging().map_err(|e| e.to_string())
}

/// 等比縮放釘選浮窗並維持原本中心位置不跑出螢幕工作區。
#[tauri::command]
pub async fn resize_pin_window(
    window: WebviewWindow,
    pins: State<'_, SharedPins>,
    id: u64,
    zoom: f64,
) -> Result<PinResizeResult, String> {
    let info = pins.get_info(id).ok_or("找不到釘選圖片")?;
    let (work, scale) = current_work_and_scale(Some(&window));
    let (w, h, applied_zoom) = pinlogic::scaled_pin_size(info.base_width, info.base_height, zoom, work, scale);
    let new_pw = (w * scale).round().max(1.0) as i32;
    let new_ph = (h * scale).round().max(1.0) as i32;

    if let (Ok(cur_pos), Ok(cur_size)) = (window.outer_position(), window.outer_size()) {
        let (nx, ny) = pinlogic::recenter_after_resize(
            cur_pos.x,
            cur_pos.y,
            cur_size.width as i32,
            cur_size.height as i32,
            new_pw,
            new_ph,
            work,
        );
        let _ = window.set_size(PhysicalSize::new(new_pw as u32, new_ph as u32));
        let _ = window.set_position(PhysicalPosition::new(nx, ny));
    } else {
        let _ = window.set_size(PhysicalSize::new(new_pw as u32, new_ph as u32));
    }

    Ok(PinResizeResult { width: w, height: h, zoom: applied_zoom })
}

/// 複製釘選浮窗的無損原圖到剪貼簿（含 PNG 透明通道與 CF_DIB）。
#[tauri::command]
pub async fn copy_pin_image(pins: State<'_, SharedPins>, id: u64) -> Result<(), String> {
    let bytes = pins.image_bytes(id).ok_or("找不到釘選圖片")?;
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        let rgba = image::load_from_memory_with_format(&bytes, ImageFormat::Png)
            .map_err(|e| format!("無法讀取圖片:{e}"))?
            .into_rgba8();
        platform::set_clipboard_png_and_dib(&bytes, rgba.width(), rgba.height(), rgba.as_raw())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 直接把釘選中的圖片送進「圖片標註與簡報美化」視窗編輯。
///
/// 重要：Windows 上 `WebviewWindowBuilder::build()` 絕不能在同步 `#[tauri::command]`
/// （WebView2 的 `WebMessageReceived` 主執行緒回呼）中呼叫，否則會導致整個程式 UI 死鎖白畫面。
/// 因此此指令必須為 `async`，並將建窗交給背景執行緒執行；開啟成功後自動關閉原本這張置頂浮窗，
/// 避免浮窗繼續擋在標註畫布正上方（編輯完可再於底列按「釘選到螢幕」釘回）。
#[tauri::command]
pub async fn open_pin_in_editor(
    app: AppHandle,
    pins: State<'_, SharedPins>,
    editor: State<'_, SharedEditor>,
    id: u64,
) -> Result<(), String> {
    let (name, width, height, png) = pins.entry_for_editor(id).ok_or("找不到釘選圖片")?;
    let pin_win = app.get_webview_window(&pin_label(id));
    if let Some(w) = &pin_win {
        let _ = w.hide();
    }

    let app_open = app.clone();
    let editor_arc = editor.inner().clone();
    let res = tauri::async_runtime::spawn_blocking(move || {
        editor::open_editor_with_png(&app_open, &editor_arc, name, width, height, png)
    })
    .await
    .map_err(|e| e.to_string())?;

    if let Err(err) = res {
        if let Some(w) = &pin_win {
            let _ = w.show();
        }
        return Err(err);
    }

    pins.remove(id);
    if let Some(w) = pin_win {
        let _ = w.close();
    }
    Ok(())
}

#[tauri::command]
pub async fn close_pin_window(app: AppHandle, pins: State<'_, SharedPins>, id: u64) -> Result<(), String> {
    pins.remove(id);
    if let Some(w) = app.get_webview_window(&pin_label(id)) {
        let _ = w.close();
    }
    Ok(())
}

/// 關閉目前全部的螢幕釘選浮窗（可從浮窗右鍵或系統匣呼叫）。
pub fn close_all(app: &AppHandle) {
    let pins = app.state::<SharedPins>();
    let ids = pins.all_ids();
    for id in ids {
        pins.remove(id);
        if let Some(w) = app.get_webview_window(&pin_label(id)) {
            let _ = w.close();
        }
    }
}

#[tauri::command]
pub async fn close_all_pin_windows(app: AppHandle) {
    close_all(&app);
}
