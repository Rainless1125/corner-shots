fn main() {
    // 圖示是在編譯時嵌進程式的(視窗圖示、系統匣圖示)。
    // 明確告訴 Cargo 圖示變更就要重新編譯,否則只換圖示時會沿用舊的編譯結果。
    println!("cargo:rerun-if-changed=icons");
    println!("cargo:rerun-if-changed=tauri.conf.json");
    tauri_build::build()
}
