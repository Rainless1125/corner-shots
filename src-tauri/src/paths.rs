use std::path::PathBuf;

/// exe 所在目錄旁的 data/ 資料夾(免安裝,刪除即移除)。
pub fn data_dir() -> PathBuf {
    let base = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|p| p.to_path_buf()))
        .unwrap_or_else(|| PathBuf::from("."));
    let dir = base.join("data");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

#[allow(dead_code)]
pub fn webview_dir() -> PathBuf {
    let dir = data_dir().join("webview");
    let _ = std::fs::create_dir_all(&dir);
    dir
}
