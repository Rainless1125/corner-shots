use std::fs;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

use crate::clipboard::{ClipboardSettings, SharedClips};
use crate::cliplogic::PinVarsSettings;
use crate::hot_corner::{HotCornerConfig, SharedConfig};
use crate::hotkey::{self, HotkeySettings, HotkeyState};
use crate::popup::{PopupSettings, SharedPopup};
use crate::library::{LibrarySettings, SharedLibrary};
use crate::tray::TrayState;
use crate::{autostart, paths, rules};

pub const EVENT_SETTINGS_CHANGED: &str = "settings-changed";

/// 寫入 data/settings.json 的設定。缺少的欄位一律補預設值,方便日後新增設定項。
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub library: LibrarySettings,
    pub hot_corner: HotCornerConfig,
    pub clipboard: ClipboardSettings,
    pub popup: PopupSettings,
    pub hotkey: HotkeySettings,
    pub pin_vars: PinVarsSettings,
}

/// 給前端的設定:自啟動狀態以登錄檔為準,不存檔。
#[derive(Debug, Serialize)]
pub struct SettingsView {
    #[serde(flatten)]
    pub settings: Settings,
    pub autostart: bool,
}

fn file() -> PathBuf {
    paths::data_dir().join("settings.json")
}

/// 讀取設定;檔案不存在用預設值,損毀時把壞檔改名保留並用預設值。
pub fn load() -> Settings {
    let path = file();
    let Ok(text) = fs::read_to_string(&path) else { return Settings::default() };
    match serde_json::from_str(&text) {
        Ok(s) => s,
        Err(_) => {
            let _ = fs::rename(&path, path.with_extension("json.bad"));
            Settings::default()
        }
    }
}

/// 先寫暫存檔再取代,避免寫到一半斷電造成設定損毀。
pub(crate) fn save_to_disk(s: &Settings) -> Result<(), String> {
    let path = file();
    let tmp = path.with_extension("json.tmp");
    let text = serde_json::to_string_pretty(s).map_err(|e| e.to_string())?;
    fs::write(&tmp, text).map_err(|e| format!("無法寫入設定:{e}"))?;
    fs::rename(&tmp, &path).map_err(|e| format!("無法寫入設定:{e}"))
}

#[tauri::command]
pub fn get_settings(
    lib: State<'_, SharedLibrary>,
    cfg: State<'_, SharedConfig>,
    clips: State<'_, SharedClips>,
    popup: State<'_, SharedPopup>,
    hotkey_state: State<'_, HotkeyState>,
) -> SettingsView {
    SettingsView {
        settings: Settings {
            library: lib.settings(),
            hot_corner: cfg.lock().unwrap().clone(),
            clipboard: clips.settings(),
            popup: PopupSettings { close_mode: popup.close_mode() },
            hotkey: hotkey_state.settings(),
            pin_vars: clips.pin_vars(),
        },
        autostart: autostart::is_enabled(),
    }
}

#[tauri::command]
pub fn save_settings(
    app: AppHandle,
    lib: State<'_, SharedLibrary>,
    cfg: State<'_, SharedConfig>,
    clips: State<'_, SharedClips>,
    popup: State<'_, SharedPopup>,
    settings: Settings,
) -> Result<(), String> {
    rules::validate(
        &settings.library.folder.to_string_lossy(),
        settings.library.max_items,
        settings.hot_corner.edge_px,
        settings.hot_corner.dwell_ms,
    )?;
    rules::validate_clip_max(settings.clipboard.max_items)?;
    rules::validate_pin_vars(&settings.pin_vars)?;
    hotkey::validate(&settings.hotkey)?;
    // 先註冊快捷鍵:被其他程式占用時整個儲存失敗,原本的設定(含快捷鍵)維持不變
    hotkey::apply(&app, &settings.hotkey)?;
    save_to_disk(&settings)?;
    // 熱區輪詢每次都讀最新設定;資料夾監看執行緒會在 1 秒內發現資料夾變更並重新監看
    lib.set_settings(settings.library.clone());
    *cfg.lock().unwrap() = settings.hot_corner.clone();
    clips.set_settings(settings.clipboard.clone()); // 關閉時會一併清空歷史
    clips.set_pin_vars(settings.pin_vars.clone());
    popup.set_close_mode(settings.popup.close_mode);
    let _ = app.emit(EVENT_SETTINGS_CHANGED, ());
    let _ = app.emit(crate::clipboard::EVENT_CHANGED, ());
    Ok(())
}

#[tauri::command]
pub fn set_autostart(app: AppHandle, tray: State<'_, TrayState>, enabled: bool) -> Result<bool, String> {
    autostart::set_enabled(enabled)?;
    let actual = autostart::is_enabled();
    tray.sync_autostart(actual);
    let _ = app.emit(EVENT_SETTINGS_CHANGED, ());
    Ok(actual)
}

fn sanitize_tab(tab: Option<&str>) -> Option<&'static str> {
    match tab {
        Some("general") => Some("general"),
        Some("hotkey") => Some("hotkey"),
        Some("vars") => Some("vars"),
        Some("backup") => Some("backup"),
        _ => None,
    }
}

#[tauri::command]
pub async fn open_settings(app: AppHandle, tab: Option<String>) -> Result<(), String> {
    let tab = sanitize_tab(tab.as_deref());
    tauri::async_runtime::spawn_blocking(move || open_settings_window_at(&app, tab))
        .await
        .map_err(|e| e.to_string())?
}

/// 設定視窗是一般視窗(可取得焦點、可輸入),與不搶焦點的彈出視窗分開。
pub fn open_settings_window(app: &AppHandle) -> Result<(), String> {
    open_settings_window_at(app, None)
}

fn open_settings_window_at(app: &AppHandle, tab: Option<&'static str>) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("settings") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        if let Some(t) = tab {
            let _ = app.emit_to("settings", "settings-tab", t);
        }
        return Ok(());
    }
    let url = match tab {
        Some(t) => format!("index.html?view=settings&tab={t}"),
        None => "index.html?view=settings".to_string(),
    };
    WebviewWindowBuilder::new(app, "settings", WebviewUrl::App(url.into()))
        .title("corner-shots 設定")
        .inner_size(460.0, 640.0)
        .resizable(false)
        .maximizable(false)
        .center()
        .build()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// 用瀏覽器開啟本專案的 GitHub 網址(Release 頁面或 zip 下載連結)。只允許本專案網址。
#[tauri::command]
pub fn open_project_url(url: String) -> Result<(), String> {
    if !rules::is_project_url(&url) {
        return Err("不允許開啟這個網址".into());
    }
    crate::platform::shell_open(&url)
}

/// 系統匣「檢查更新…」:開啟設定視窗並立即檢查。
/// 視窗已開著就通知它檢查;否則以 ?check=1 開啟,載入後自動檢查。
pub fn open_settings_and_check(app: &AppHandle) {
    if app.get_webview_window("settings").is_some() {
        let _ = open_settings_window(app);
        let _ = app.emit_to("settings", "check-update", ());
        return;
    }
    let _ = WebviewWindowBuilder::new(app, "settings", WebviewUrl::App("index.html?view=settings&check=1".into()))
        .title("corner-shots 設定")
        .inner_size(460.0, 640.0)
        .resizable(false)
        .maximizable(false)
        .center()
        .build();
}
