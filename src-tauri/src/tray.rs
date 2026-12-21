use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Wry};

use crate::hot_corner::SharedConfig;
use crate::library::SharedLibrary;
use crate::popup::{self, SharedPopup};
use crate::{autostart, settings};

/// 供設定視窗切換自啟動時,同步更新系統匣選單的勾選狀態。
pub struct TrayState {
    autostart: CheckMenuItem<Wry>,
}

impl TrayState {
    pub fn sync_autostart(&self, on: bool) {
        let _ = self.autostart.set_checked(on);
    }
}

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let version = MenuItem::with_id(app, "version", format!("corner-shots v{}", app.package_info().version), false, None::<&str>)?;
    let show = MenuItem::with_id(app, "show", "顯示視窗", true, None::<&str>)?;
    let screenshot = MenuItem::with_id(app, "screenshot", "啟動內建截圖", true, None::<&str>)?;
    let close_pins = MenuItem::with_id(app, "close-pins", "關閉全部螢幕釘選", true, None::<&str>)?;
    let open_folder = MenuItem::with_id(app, "open-folder", "開啟截圖資料夾", true, None::<&str>)?;
    let settings_item = MenuItem::with_id(app, "settings", "設定…", true, None::<&str>)?;
    let check_update = MenuItem::with_id(app, "check-update", "檢查更新…", true, None::<&str>)?;
    let auto = CheckMenuItem::with_id(app, "autostart", "開機自動啟動", true, autostart::is_enabled(), None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "結束", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[&version, &PredefinedMenuItem::separator(app)?, &show, &screenshot, &close_pins, &open_folder, &PredefinedMenuItem::separator(app)?, &settings_item, &auto, &check_update, &PredefinedMenuItem::separator(app)?, &quit],
    )?;

    app.manage(TrayState { autostart: auto.clone() });

    let mut builder = TrayIconBuilder::with_id("main")
        .tooltip("corner-shots")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => show_popup(app),
            "screenshot" => crate::actions::trigger_windows_screenshot(app),
            "close-pins" => crate::pin::close_all(app),
            "settings" => { let _ = settings::open_settings_window(app); }
            "check-update" => settings::open_settings_and_check(app),
            "open-folder" => open_folder_in_explorer(app),
            "autostart" => {
                let want = !autostart::is_enabled();
                let _ = autostart::set_enabled(want);
                if let Some(t) = app.try_state::<TrayState>() {
                    t.sync_autostart(autostart::is_enabled()); // 失敗時還原勾選
                }
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                toggle_popup(tray.app_handle()); // 左鍵:開著就關、關著就開
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

/// 快捷鍵與系統匣左鍵:切換顯示。
pub fn toggle_popup(app: &AppHandle) {
    let popup_state: SharedPopup = app.state::<SharedPopup>().inner().clone();
    let cfg: SharedConfig = app.state::<SharedConfig>().inner().clone();
    popup::toggle_at_cursor(app, &popup_state, &cfg);
}

pub fn show_popup(app: &AppHandle) {
    let popup_state: SharedPopup = app.state::<SharedPopup>().inner().clone();
    let cfg: SharedConfig = app.state::<SharedConfig>().inner().clone();
    popup::show_at_cursor(app, &popup_state, &cfg);
}

fn open_folder_in_explorer(app: &AppHandle) {
    let lib = app.state::<SharedLibrary>();
    let folder = lib.settings().folder;
    #[cfg(windows)]
    {
        let _ = std::process::Command::new("explorer").arg(folder).spawn();
    }
    #[cfg(not(windows))]
    let _ = folder;
}
