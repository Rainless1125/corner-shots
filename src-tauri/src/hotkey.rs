//! 全域快捷鍵:支援「叫出/收起視窗」、「直接螢幕取字」與「直接螢幕取色」。
//! 預設皆關閉,由使用者在設定中開啟並自訂。

use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::{colorpick, debuglog, ocrpick, rules, tray};

pub const DEFAULT_KEYS: &str = "Ctrl+Alt+Space";
pub const DEFAULT_OCR_KEYS: &str = "Ctrl+Alt+KeyO";
pub const DEFAULT_COLOR_KEYS: &str = "Ctrl+Alt+KeyC";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct HotkeySettings {
    pub enabled: bool,
    /// 例如 "Ctrl+Alt+Space";按鍵名稱使用 KeyboardEvent.code(KeyA、Digit1、Space、F1…)
    pub keys: String,
    pub ocr_enabled: bool,
    pub ocr_keys: String,
    pub color_enabled: bool,
    pub color_keys: String,
}

impl Default for HotkeySettings {
    fn default() -> Self {
        Self {
            enabled: false,
            keys: DEFAULT_KEYS.into(),
            ocr_enabled: false,
            ocr_keys: DEFAULT_OCR_KEYS.into(),
            color_enabled: false,
            color_keys: DEFAULT_COLOR_KEYS.into(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum HotkeyAction {
    TogglePopup,
    PickOcr,
    PickColor,
}

struct HotkeyInner {
    settings: HotkeySettings,
    bindings: Vec<(Shortcut, HotkeyAction)>,
}

/// 目前生效中的快捷鍵設定與已註冊綁定
pub struct HotkeyState(Mutex<HotkeyInner>);

impl HotkeyState {
    pub fn new(settings: HotkeySettings) -> Self {
        Self(Mutex::new(HotkeyInner { settings, bindings: Vec::new() }))
    }

    pub fn settings(&self) -> HotkeySettings {
        self.0.lock().unwrap().settings.clone()
    }
}

pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                dispatch(app, shortcut);
            }
        })
        .build()
}

fn dispatch(app: &AppHandle, shortcut: &Shortcut) {
    let action = app
        .state::<HotkeyState>()
        .0
        .lock()
        .unwrap()
        .bindings
        .iter()
        .find(|(s, _)| s == shortcut)
        .map(|(_, a)| *a);
    match action {
        Some(HotkeyAction::TogglePopup) => tray::toggle_popup(app),
        Some(HotkeyAction::PickOcr) => ocrpick::trigger(app, false),
        Some(HotkeyAction::PickColor) => colorpick::trigger(app, false),
        None => {}
    }
}

fn parse(keys: &str) -> Result<Shortcut, String> {
    rules::validate_hotkey(keys)?;
    keys.parse::<Shortcut>().map_err(|_| format!("無法辨識的快捷鍵:{keys}"))
}

fn enabled_entries(s: &HotkeySettings) -> Vec<(HotkeyAction, &str)> {
    let mut out = Vec::with_capacity(3);
    if s.enabled {
        out.push((HotkeyAction::TogglePopup, s.keys.as_str()));
    }
    if s.ocr_enabled {
        out.push((HotkeyAction::PickOcr, s.ocr_keys.as_str()));
    }
    if s.color_enabled {
        out.push((HotkeyAction::PickColor, s.color_keys.as_str()));
    }
    out
}

/// 驗證所有已啟用的快捷鍵並檢查是否有重複組合。
fn parse_bindings(s: &HotkeySettings) -> Result<Vec<(Shortcut, HotkeyAction, &str)>, String> {
    let mut out: Vec<(Shortcut, HotkeyAction, &str)> = Vec::new();
    for (action, keys) in enabled_entries(s) {
        let shortcut = parse(keys)?;
        if out.iter().any(|(existing, _, _)| existing == &shortcut) {
            return Err("快捷鍵不可重複,請為不同功能設定不同的組合鍵".into());
        }
        out.push((shortcut, action, keys));
    }
    Ok(out)
}

/// 驗證設定中的已啟用快捷鍵(格式與不可重複)。
pub fn validate(s: &HotkeySettings) -> Result<(), String> {
    parse_bindings(s).map(|_| ())
}

/// 全部取消後依設定嚴格重新註冊;任一組失敗即回傳錯誤。
fn register_all(app: &AppHandle, s: &HotkeySettings) -> Result<Vec<(Shortcut, HotkeyAction)>, String> {
    let parsed = parse_bindings(s)?;
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    let mut active = Vec::with_capacity(parsed.len());
    for (shortcut, action, keys) in parsed {
        gs.register(shortcut)
            .map_err(|_| format!("無法註冊快捷鍵 {}:可能已被其他程式或 Windows 使用,請換一組", keys))?;
        active.push((shortcut, action));
    }
    Ok(active)
}

/// 盡力註冊所有已啟用的快捷鍵(啟動與恢復時用):單一快捷鍵被占用時不影響其餘快捷鍵。
fn register_best_effort(app: &AppHandle, s: &HotkeySettings) -> Vec<(Shortcut, HotkeyAction)> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    let mut active: Vec<(Shortcut, HotkeyAction)> = Vec::new();
    for (action, keys) in enabled_entries(s) {
        match parse(keys) {
            Ok(shortcut) => {
                if active.iter().any(|(existing, _)| existing == &shortcut) {
                    debuglog::log(&format!("hotkey duplicate skipped: {keys}"));
                    continue;
                }
                match gs.register(shortcut) {
                    Ok(()) => active.push((shortcut, action)),
                    Err(_) => debuglog::log(&format!("hotkey register failed: {keys}")),
                }
            }
            Err(e) => debuglog::log(&format!("hotkey invalid: {e}")),
        }
    }
    active
}

/// 套用新設定;註冊失敗時恢復原本的快捷鍵並回傳錯誤。
pub fn apply(app: &AppHandle, new: &HotkeySettings) -> Result<(), String> {
    let state = app.state::<HotkeyState>();
    let old = state.settings();
    match register_all(app, new) {
        Ok(bindings) => {
            let mut guard = state.0.lock().unwrap();
            guard.settings = new.clone();
            guard.bindings = bindings;
            Ok(())
        }
        Err(e) => {
            let bindings = register_best_effort(app, &old);
            state.0.lock().unwrap().bindings = bindings;
            Err(e)
        }
    }
}

/// 啟動時註冊;失敗(例如已被占用)只記錄,不影響程式啟動與其他快捷鍵。
pub fn init(app: &AppHandle) {
    let state = app.state::<HotkeyState>();
    let s = state.settings();
    let bindings = register_best_effort(app, &s);
    state.0.lock().unwrap().bindings = bindings;
}

/// 設定視窗錄製快捷鍵期間暫停,否則按下目前的快捷鍵會直接觸發對應動作,錄不到。
#[tauri::command]
pub fn suspend_hotkey(app: AppHandle) {
    let _ = app.global_shortcut().unregister_all();
}

/// 錄製結束(或取消)後恢復目前生效中的快捷鍵。
#[tauri::command]
pub fn resume_hotkey(app: AppHandle) {
    let state = app.state::<HotkeyState>();
    let s = state.settings();
    let bindings = register_best_effort(&app, &s);
    state.0.lock().unwrap().bindings = bindings;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_deserialize_backwards_compatible() {
        let s: HotkeySettings = serde_json::from_str(r#"{"enabled":true,"keys":"Ctrl+Alt+KeyK"}"#).unwrap();
        assert!(s.enabled);
        assert_eq!(s.keys, "Ctrl+Alt+KeyK");
        assert!(!s.ocr_enabled);
        assert_eq!(s.ocr_keys, DEFAULT_OCR_KEYS);
        assert!(!s.color_enabled);
        assert_eq!(s.color_keys, DEFAULT_COLOR_KEYS);
    }

    #[test]
    fn rejects_duplicate_enabled_hotkeys() {
        let s = HotkeySettings {
            enabled: true,
            keys: "Ctrl+Alt+KeyO".into(),
            ocr_enabled: true,
            ocr_keys: "Alt+Ctrl+KeyO".into(), // 修飾鍵順序不同但同一個組合鍵
            color_enabled: false,
            color_keys: "Ctrl+Alt+KeyO".into(),
        };
        assert!(validate(&s).is_err());

        // 其中一個未啟用時不算衝突
        let ok = HotkeySettings { ocr_enabled: false, ..s };
        assert!(validate(&ok).is_ok());
    }

    #[test]
    fn accepts_distinct_enabled_hotkeys() {
        let s = HotkeySettings {
            enabled: true,
            keys: DEFAULT_KEYS.into(),
            ocr_enabled: true,
            ocr_keys: DEFAULT_OCR_KEYS.into(),
            color_enabled: true,
            color_keys: DEFAULT_COLOR_KEYS.into(),
        };
        assert_eq!(parse_bindings(&s).unwrap().len(), 3);
    }
}
