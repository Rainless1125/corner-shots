//! 全域快捷鍵:按下即切換彈出視窗(開著就關、關著就開)。預設關閉,由使用者在設定中開啟並自訂。

use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::{debuglog, rules, tray};

pub const DEFAULT_KEYS: &str = "Ctrl+Alt+Space";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct HotkeySettings {
    pub enabled: bool,
    /// 例如 "Ctrl+Alt+Space";按鍵名稱使用 KeyboardEvent.code(KeyA、Digit1、Space、F1…)
    pub keys: String,
}

impl Default for HotkeySettings {
    fn default() -> Self {
        Self { enabled: false, keys: DEFAULT_KEYS.into() }
    }
}

/// 目前生效中的快捷鍵設定
pub struct HotkeyState(pub Mutex<HotkeySettings>);

pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, _shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                tray::toggle_popup(app);
            }
        })
        .build()
}

fn parse(keys: &str) -> Result<Shortcut, String> {
    rules::validate_hotkey(keys)?;
    keys.parse::<Shortcut>().map_err(|_| format!("無法辨識的快捷鍵:{keys}"))
}

/// 程式只會有一組快捷鍵:先全部取消,再依設定註冊。
fn register(app: &AppHandle, s: &HotkeySettings) -> Result<(), String> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    if !s.enabled {
        return Ok(());
    }
    let shortcut = parse(&s.keys)?;
    gs.register(shortcut)
        .map_err(|_| format!("無法註冊快捷鍵 {}:可能已被其他程式或 Windows 使用,請換一組", s.keys))
}

/// 套用新設定;註冊失敗時恢復原本的快捷鍵並回傳錯誤。
pub fn apply(app: &AppHandle, new: &HotkeySettings) -> Result<(), String> {
    let state = app.state::<HotkeyState>();
    let old = state.0.lock().unwrap().clone();
    match register(app, new) {
        Ok(()) => {
            *state.0.lock().unwrap() = new.clone();
            Ok(())
        }
        Err(e) => {
            let _ = register(app, &old);
            Err(e)
        }
    }
}

/// 啟動時註冊;失敗(例如已被占用)只記錄,不影響程式啟動。
pub fn init(app: &AppHandle) {
    let s = app.state::<HotkeyState>().0.lock().unwrap().clone();
    if let Err(e) = register(app, &s) {
        debuglog::log(&format!("hotkey: {e}"));
    }
}

/// 設定視窗錄製快捷鍵期間暫停,否則按下目前的快捷鍵會直接觸發彈出視窗,錄不到。
#[tauri::command]
pub fn suspend_hotkey(app: AppHandle) {
    let _ = app.global_shortcut().unregister_all();
}

/// 錄製結束(或取消)後恢復目前生效中的快捷鍵。
#[tauri::command]
pub fn resume_hotkey(app: AppHandle) {
    let s = app.state::<HotkeyState>().0.lock().unwrap().clone();
    let _ = register(&app, &s);
}
