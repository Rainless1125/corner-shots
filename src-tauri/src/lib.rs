mod paths;

pub fn run() {
    // WebView2 的使用者資料放在 exe 旁邊的 data/webview,不寫入 %APPDATA% / %LOCALAPPDATA%
    #[cfg(windows)]
    std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", paths::webview_dir());

    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("啟動 corner-shots 失敗");
}
