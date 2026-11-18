mod geometry;
mod hot_corner;
mod paths;
mod platform;
mod trigger;

use std::sync::{Arc, Mutex};
use tauri::Manager;

pub fn run() {
    // WebView2 的使用者資料放在 exe 旁邊的 data/webview,不寫入 %APPDATA% / %LOCALAPPDATA%
    #[cfg(windows)]
    std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", paths::webview_dir());

    let config: hot_corner::SharedConfig =
        Arc::new(Mutex::new(hot_corner::HotCornerConfig::default()));

    tauri::Builder::default()
        .manage(config.clone())
        .invoke_handler(tauri::generate_handler![
            hot_corner::get_hot_corner_config,
            hot_corner::set_hot_corner_config
        ])
        .setup(move |app| {
            hot_corner::spawn(app.handle().clone(), config.clone());
            let _ = app.get_webview_window("main");
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("啟動 corner-shots 失敗");
}
