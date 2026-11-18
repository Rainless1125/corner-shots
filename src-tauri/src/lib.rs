mod geometry;
mod actions;
mod hot_corner;
mod library;
mod paths;
mod platform;
mod popup;
mod scan;
mod trigger;

use std::sync::{Arc, Mutex};

pub fn run() {
    // WebView2 的使用者資料放在 exe 旁邊的 data/webview,不寫入 %APPDATA% / %LOCALAPPDATA%
    #[cfg(windows)]
    std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", paths::webview_dir());

    let config: hot_corner::SharedConfig =
        Arc::new(Mutex::new(hot_corner::HotCornerConfig::default()));

    let popup: popup::SharedPopup = Arc::new(popup::PopupState::default());

    let library = library::Library::new();

    tauri::Builder::default()
        .register_asynchronous_uri_scheme_protocol("thumb", |ctx, req, responder| {
            library::handle_thumb_request(ctx.app_handle(), req, responder);
        })
        .manage(config.clone())
        .manage(popup.clone())
        .manage(library.clone())
        .invoke_handler(tauri::generate_handler![
            hot_corner::get_hot_corner_config,
            hot_corner::set_hot_corner_config,
            popup::set_popup_hold,
            popup::hide_popup,
            popup::set_vibrancy,
            popup::set_popup_focusable,
            library::list_screenshots,
            library::get_library_settings,
            library::set_library_settings,
            actions::copy_image,
            actions::copy_path,
            actions::start_drag
        ])
        .setup(move |app| {
            popup::setup_window(app.handle());
            library::spawn_watcher(app.handle().clone(), library.clone());
            hot_corner::spawn(app.handle().clone(), config.clone(), popup.clone());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("啟動 corner-shots 失敗");
}
