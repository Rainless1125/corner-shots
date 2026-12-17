//! 點選縮圖後的動作:複製圖片、複製路徑、拖曳檔案到其他程式;以及複製一般文字。

use std::thread;
use std::time::Duration;

use tauri::{AppHandle, State};

use crate::library::SharedLibrary;
use crate::popup::SharedPopup;

/// 剪貼簿可能被其他程式短暫占用,失敗時重試幾次。
pub(crate) fn with_clipboard<T>(mut f: impl FnMut(&mut arboard::Clipboard) -> Result<T, arboard::Error>) -> Result<T, String> {
    let mut last = String::new();
    for _ in 0..5 {
        match arboard::Clipboard::new().map_err(|e| e.to_string()).and_then(|mut c| f(&mut c).map_err(|e| e.to_string())) {
            Ok(v) => return Ok(v),
            Err(e) => last = e,
        }
        thread::sleep(Duration::from_millis(60));
    }
    Err(format!("剪貼簿無法使用:{last}"))
}

/// 複製「原圖」(不是縮圖)到剪貼簿。
#[tauri::command]
pub async fn copy_image(lib: State<'_, SharedLibrary>, id: String) -> Result<(), String> {
    let path = lib.path_for(&id)?;
    // 解碼大圖較耗時,放到阻塞執行緒避免卡住其他指令
    tauri::async_runtime::spawn_blocking(move || {
        let rgba = image::open(&path).map_err(|e| format!("無法讀取圖片:{e}"))?.to_rgba8();
        let (w, h) = (rgba.width() as usize, rgba.height() as usize);
        let bytes = rgba.into_raw();
        with_clipboard(|c| {
            c.set_image(arboard::ImageData { width: w, height: h, bytes: std::borrow::Cow::Borrowed(&bytes) })
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 複製檔案完整路徑(文字)。
#[tauri::command]
pub fn copy_path(lib: State<'_, SharedLibrary>, id: String) -> Result<(), String> {
    let path = lib.path_for(&id)?.to_string_lossy().into_owned();
    with_clipboard(|c| c.set_text(path.clone()))
}

/// 複製一段文字(「工具」分頁的計算結果、色碼、OCR 辨識文字)。長度有上限,避免前端誤送超大內容。
#[tauri::command]
pub fn copy_text(text: String) -> Result<(), String> {
    if text.is_empty() || text.len() > 64 * 1024 {
        return Err("無法複製這段文字".into());
    }
    with_clipboard(|c| c.set_text(text.clone()))
}

/// 開始原生 OLE 檔案拖放(行為與檔案總管拖曳相同)。
/// 拖曳期間暫停「離開自動收起」;成功投放後,在「移開即關」模式下收起視窗。
#[cfg(windows)]
fn begin_drag(app: &AppHandle, popup: &SharedPopup, paths: Vec<std::path::PathBuf>, image: drag::Image) -> Result<(), String> {
    use tauri::Manager;
    let win = app.get_webview_window("main").ok_or("找不到主視窗")?;
    let popup = popup.clone();
    popup.set_hold(true);
    let (app2, popup2) = (app.clone(), popup.clone());
    // OLE 拖放必須在擁有視窗的主執行緒執行;DoDragDrop 會一直阻塞到放開滑鼠
    app.run_on_main_thread(move || {
        let (app3, popup3) = (app2.clone(), popup2.clone());
        let result = drag::start_drag(
            &win,
            drag::DragItem::Files(paths),
            image,
            move |res, _| {
                popup3.set_hold(false);
                // 「按 × 關閉」模式下保持開著,方便連續拖曳
                if matches!(res, drag::DragResult::Dropped)
                    && popup3.close_mode() == crate::popup::CloseMode::Leave
                {
                    crate::popup::hide(&app3, &popup3);
                }
            },
            drag::Options::default(),
        );
        if result.is_err() {
            popup2.set_hold(false);
        }
    })
    .map_err(|e| e.to_string())
}

/// 以原生檔案拖放把截圖拖到其他程式(預覽圖為縮圖)。
#[tauri::command]
pub async fn start_drag(
    app: AppHandle,
    lib: State<'_, SharedLibrary>,
    popup: State<'_, SharedPopup>,
    id: String,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        let path = lib.path_for(&id)?;
        let preview = lib.thumb_file(&id)?;
        begin_drag(&app, popup.inner(), vec![path], drag::Image::File(preview))
    }
    #[cfg(not(windows))]
    {
        let _ = (app, lib, popup, id);
        Err("目前平台不支援拖曳".into())
    }
}

/// 「檔案」分頁:把選取的多個檔案一次拖到目標資料夾(預覽圖為 App 圖示)。
#[tauri::command]
pub async fn start_drag_files(
    app: AppHandle,
    clips: State<'_, crate::clipboard::SharedClips>,
    popup: State<'_, SharedPopup>,
    ids: Vec<u64>,
) -> Result<(), String> {
    let paths = crate::clipboard::drag_paths(clips.inner(), &ids);
    if paths.is_empty() {
        return Err("選取的檔案都已不存在".into());
    }
    #[cfg(windows)]
    {
        const ICON: &[u8] = include_bytes!("../icons/drag.png");
        begin_drag(&app, popup.inner(), paths.into_iter().map(Into::into).collect(), drag::Image::Raw(ICON.to_vec()))
    }
    #[cfg(not(windows))]
    {
        let _ = (app, popup, paths);
        Err("目前平台不支援拖曳".into())
    }
}

// ---------------- 截圖右鍵選單 ----------------

/// 開啟檔案位置:在檔案總管中選取這張截圖,並收起彈出視窗(使用者要切到檔案總管)。
#[tauri::command]
pub fn reveal_shot(app: AppHandle, lib: State<'_, SharedLibrary>, popup: State<'_, SharedPopup>, id: String) -> Result<(), String> {
    let path = lib.path_for(&id)?;
    crate::platform::reveal_in_explorer(&path.to_string_lossy())?;
    crate::popup::hide(&app, popup.inner());
    Ok(())
}

/// 用預設程式開啟,並收起彈出視窗。
#[tauri::command]
pub fn open_shot(app: AppHandle, lib: State<'_, SharedLibrary>, popup: State<'_, SharedPopup>, id: String) -> Result<(), String> {
    let path = lib.path_for(&id)?;
    crate::platform::shell_open(&path.to_string_lossy())?;
    crate::popup::hide(&app, popup.inner());
    Ok(())
}

/// 刪除到資源回收筒(可復原)。資料夾監看會偵測到變更並更新清單。
#[tauri::command]
pub fn trash_shot(lib: State<'_, SharedLibrary>, id: String) -> Result<(), String> {
    let path = lib.path_for(&id)?;
    crate::platform::move_to_recycle_bin(&path.to_string_lossy())
}

/// 隱藏彈出視窗後等多久才呼叫系統截圖(180ms 動畫 + 140ms DWM 緩衝),避免截到自己。
const SCREENSHOT_HIDE_WAIT: Duration = Duration::from_millis(320);

fn launch_on_main_thread(app: &AppHandle) -> Result<(), String> {
    let (tx, rx) = std::sync::mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(crate::platform::launch_windows_screenshot());
    })
    .map_err(|e| e.to_string())?;
    rx.recv().map_err(|e| e.to_string())?
}

/// 啟動 Windows 內建截圖工具(等同 Win+Shift+S)。
/// 先收起彈出視窗並等待隱藏動畫結束再啟動,避免把本程式視窗截進畫面。
#[tauri::command]
pub async fn launch_screenshot(
    app: AppHandle,
    popup: State<'_, SharedPopup>,
    config: State<'_, crate::hot_corner::SharedConfig>,
) -> Result<(), String> {
    let was_visible = popup.is_visible();
    if was_visible {
        crate::popup::hide(&app, popup.inner());
    }
    let app2 = app.clone();
    let popup2 = popup.inner().clone();
    let config2 = config.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        if was_visible {
            thread::sleep(SCREENSHOT_HIDE_WAIT);
        }
        let res = launch_on_main_thread(&app2);
        if let Err(ref e) = res {
            crate::debuglog::log(&format!("launch_screenshot failed: {e}"));
            if was_visible {
                crate::popup::show_at_cursor(&app2, &popup2, &config2);
            }
        }
        res
    })
    .await
    .map_err(|e| e.to_string())?
}

/// 系統匣選單呼叫:若視窗開著先收起,再啟動 Windows 內建截圖。
pub fn trigger_windows_screenshot(app: &AppHandle) {
    use tauri::Manager;
    let popup = app.state::<SharedPopup>().inner().clone();
    let was_visible = popup.is_visible();
    if was_visible {
        crate::popup::hide(app, &popup);
    }
    let app2 = app.clone();
    let _ = thread::Builder::new().name("launch-screenshot".into()).spawn(move || {
        if was_visible {
            thread::sleep(SCREENSHOT_HIDE_WAIT);
        }
        if let Err(e) = launch_on_main_thread(&app2) {
            crate::debuglog::log(&format!("tray launch_screenshot failed: {e}"));
        }
    });
}

