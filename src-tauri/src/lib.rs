mod geometry;
mod hot_corner;
mod paths;
mod platform;
mod popup;
mod trigger;

use std::sync::{Arc, Mutex};

pub fn run() {
    // WebView2 的使用者資料放在 exe 旁邊的 data/webview,不寫入 %APPDATA% / %LOCALAPPDATA%
    #[cfg(windows)]
    std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", paths::webview_dir());

    let config: hot_corner::SharedConfig =
        Arc::new(Mutex::new(hot_corner::HotCornerConfig::default()));

    let popup: popup::SharedPopup = Arc::new(popup::PopupState::default());

    tauri::Builder::default()
        .manage(config.clone())
        .manage(popup.clone())
        .invoke_handler(tauri::generate_handler![
            hot_corner::get_hot_corner_config,
            hot_corner::set_hot_corner_config,
            popup::set_popup_hold,
            popup::hide_popup
        ])
        .setup(move |app| {
            popup::setup_window(app.handle());
            hot_corner::spawn(app.handle().clone(), config.clone(), popup.clone());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("啟動 corner-shots 失敗");
}
