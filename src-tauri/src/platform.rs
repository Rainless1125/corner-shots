//! 游標與螢幕查詢。Windows 以外的平台只提供空實作,讓專案能在其他系統編譯與測試。

use crate::geometry::Rect;

#[derive(Debug, Clone, Copy)]
pub struct CursorInfo {
    pub x: i32,
    pub y: i32,
    /// 游標所在螢幕的完整範圍(實體像素)
    pub monitor: Rect,
    /// 游標所在螢幕的工作區(扣掉工作列,實體像素)
    pub work_area: Rect,
    /// 縮放比例,1.0 = 96 DPI
    pub scale: f64,
}

#[cfg(windows)]
pub fn cursor_info() -> Option<CursorInfo> {
    use windows_sys::Win32::Foundation::{POINT, RECT};
    use windows_sys::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };
    use windows_sys::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
    use windows_sys::Win32::UI::WindowsAndMessaging::GetCursorPos;

    fn conv(r: RECT) -> Rect {
        Rect { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
    }

    unsafe {
        let mut pt = POINT { x: 0, y: 0 };
        if GetCursorPos(&mut pt) == 0 {
            return None; // 例如鎖定畫面、UAC 安全桌面時會失敗
        }
        let hmon = MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST);
        let mut mi: MONITORINFO = std::mem::zeroed();
        mi.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
        if GetMonitorInfoW(hmon, &mut mi) == 0 {
            return None;
        }
        let (mut dpi_x, mut dpi_y) = (96u32, 96u32);
        if GetDpiForMonitor(hmon, MDT_EFFECTIVE_DPI, &mut dpi_x, &mut dpi_y) != 0 {
            dpi_x = 96;
        }
        Some(CursorInfo {
            x: pt.x,
            y: pt.y,
            monitor: conv(mi.rcMonitor),
            work_area: conv(mi.rcWork),
            scale: dpi_x as f64 / 96.0,
        })
    }
}

#[cfg(not(windows))]
pub fn cursor_info() -> Option<CursorInfo> {
    None
}

/// 讓視窗被點擊時不取得焦點,且不出現在 Alt+Tab(WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW)。
#[cfg(windows)]
pub fn make_no_activate(hwnd: windows_sys::Win32::Foundation::HWND) {
    use windows_sys::Win32::UI::WindowsAndMessaging::*;
    unsafe {
        let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        SetWindowLongPtrW(
            hwnd,
            GWL_EXSTYLE,
            ex | (WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW) as isize,
        );
    }
}

/// 開關 WS_EX_NOACTIVATE。搜尋框需要鍵盤輸入時暫時關閉,結束後再開啟。
#[cfg(windows)]
pub fn set_no_activate(hwnd: windows_sys::Win32::Foundation::HWND, on: bool) {
    use windows_sys::Win32::UI::WindowsAndMessaging::*;
    unsafe {
        let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        let flag = WS_EX_NOACTIVATE as isize;
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, if on { ex | flag } else { ex & !flag });
    }
}

/// Win11:要求 DWM 以圓角繪製視窗(Win10 會忽略)。
#[cfg(windows)]
pub fn round_corners(hwnd: windows_sys::Win32::Foundation::HWND) {
    use windows_sys::Win32::Graphics::Dwm::DwmSetWindowAttribute;
    const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
    const DWMWCP_ROUND: i32 = 2;
    unsafe {
        DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            &DWMWCP_ROUND as *const i32 as *const _,
            std::mem::size_of::<i32>() as u32,
        );
    }
}

/// 設定視窗的深淺色(DWMWA_USE_IMMERSIVE_DARK_MODE)。
/// Win11 的 Acrylic 材質染色由這個屬性決定(window-vibrancy 的自訂顏色在 Win11 上不會生效)。
#[cfg(windows)]
pub fn set_dark_mode(hwnd: windows_sys::Win32::Foundation::HWND, dark: bool) {
    use windows_sys::Win32::Graphics::Dwm::DwmSetWindowAttribute;
    const DWMWA_USE_IMMERSIVE_DARK_MODE: u32 = 20;
    let flag: i32 = dark as i32;
    unsafe {
        DwmSetWindowAttribute(
            hwnd,
            DWMWA_USE_IMMERSIVE_DARK_MODE,
            &flag as *const i32 as *const _,
            std::mem::size_of::<i32>() as u32,
        );
    }
}

/// 診斷用:目前的標題列啟用狀態、系統材質種類、前景視窗是否為自己。
#[cfg(windows)]
pub fn frame_state(hwnd: windows_sys::Win32::Foundation::HWND) -> String {
    use windows_sys::Win32::Graphics::Dwm::DwmGetWindowAttribute;
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowInfo, WINDOWINFO};
    const DWMWA_SYSTEMBACKDROP_TYPE: u32 = 38;
    const WS_ACTIVECAPTION: u32 = 0x0001;
    unsafe {
        let mut info: WINDOWINFO = std::mem::zeroed();
        info.cbSize = std::mem::size_of::<WINDOWINFO>() as u32;
        let active = if GetWindowInfo(hwnd, &mut info) != 0 {
            if info.dwWindowStatus & WS_ACTIVECAPTION != 0 { "active" } else { "inactive" }
        } else {
            "?"
        };
        let mut backdrop: i32 = -1;
        DwmGetWindowAttribute(
            hwnd,
            DWMWA_SYSTEMBACKDROP_TYPE,
            &mut backdrop as *mut i32 as *mut _,
            std::mem::size_of::<i32>() as u32,
        );
        let fg_self = GetForegroundWindow() == hwnd;
        format!("caption={active} backdrop={backdrop} foreground_is_self={fg_self}")
    }
}

/// 讓 DWM 永遠把視窗當成「啟用中」來繪製,但不真的取得焦點。
/// 毛玻璃材質在視窗被判定為未啟用時會退化成純色灰底;我們的視窗刻意從不取得焦點,
/// 所以改為攔截 WM_NCACTIVATE,一律以「啟用」處理。
#[cfg(windows)]
pub fn keep_frame_active(hwnd: windows_sys::Win32::Foundation::HWND) {
    use windows_sys::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
    use windows_sys::Win32::UI::WindowsAndMessaging::{SendMessageW, WM_NCACTIVATE};

    unsafe extern "system" fn proc(
        hwnd: windows_sys::Win32::Foundation::HWND,
        msg: u32,
        wparam: usize,
        lparam: isize,
        _id: usize,
        _data: usize,
    ) -> isize {
        if msg == WM_NCACTIVATE {
            return unsafe { DefSubclassProc(hwnd, msg, 1, lparam) };
        }
        unsafe { DefSubclassProc(hwnd, msg, wparam, lparam) }
    }

    unsafe {
        SetWindowSubclass(hwnd, Some(proc), 1, 0);
        SendMessageW(hwnd, WM_NCACTIVATE, 1, 0);
    }
}

/// 顯示並置頂,但不啟用(不搶走目前視窗的焦點)。
#[cfg(windows)]
pub fn show_no_activate(hwnd: windows_sys::Win32::Foundation::HWND) {
    use windows_sys::Win32::UI::WindowsAndMessaging::*;
    unsafe {
        ShowWindow(hwnd, SW_SHOWNOACTIVATE);
        SetWindowPos(
            hwnd,
            HWND_TOPMOST,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
        );
    }
}

/// 隱藏視窗。與 show_no_activate 成對使用(兩者都繞過 Tauri/tao 的可見性狀態)。
#[cfg(windows)]
pub fn hide_window(hwnd: windows_sys::Win32::Foundation::HWND) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_HIDE};
    unsafe {
        ShowWindow(hwnd, SW_HIDE);
    }
}

/// 讓視窗取得鍵盤焦點(搜尋框用)。
#[cfg(windows)]
pub fn focus_window(hwnd: windows_sys::Win32::Foundation::HWND) {
    use windows_sys::Win32::UI::WindowsAndMessaging::SetForegroundWindow;
    unsafe {
        SetForegroundWindow(hwnd);
    }
}

/// 檢查目前前景視窗是否真的完整蓋住「游標所在螢幕」(遊戲、簡報、全螢幕影片)。
/// 不使用系統層級的 SHQueryUserNotificationState:它在雙螢幕播放全螢幕影片、遠端桌面
/// 或特定背景程式存在時會對整個系統持續回報 QUNS_BUSY,導致另一顆螢幕熱角失效。
/// 若有符合的全螢幕視窗,回傳其 Win32 視窗類別名稱(不含視窗標題等個人資訊,僅供 debug.log)。
#[cfg(windows)]
pub fn fullscreen_window_on(monitor: Rect) -> Option<String> {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetDesktopWindow, GetForegroundWindow, GetShellWindow, GetWindowRect,
        GetWindowThreadProcessId, IsIconic, IsWindowVisible,
    };

    unsafe {
        let fg = GetForegroundWindow();
        if fg.is_null() || fg == GetDesktopWindow() || fg == GetShellWindow() {
            return None;
        }
        if IsWindowVisible(fg) == 0 || IsIconic(fg) != 0 {
            return None;
        }
        // 不擋本程式自己的視窗
        let mut pid: u32 = 0;
        GetWindowThreadProcessId(fg, &mut pid);
        if pid == std::process::id() {
            return None;
        }
        // 排除被系統隱藏(例如另一個虛擬桌面)的 UWP 視窗
        let mut cloaked: u32 = 0;
        if DwmGetWindowAttribute(
            fg,
            DWMWA_CLOAKED as u32,
            &mut cloaked as *mut u32 as *mut _,
            std::mem::size_of::<u32>() as u32,
        ) == 0
            && cloaked != 0
        {
            return None;
        }
        let mut class_buf = [0u16; 128];
        let len = GetClassNameW(fg, class_buf.as_mut_ptr(), class_buf.len() as i32);
        let class = if len > 0 { String::from_utf16_lossy(&class_buf[..len as usize]) } else { String::new() };
        if crate::geometry::is_shell_desktop_class(&class) {
            return None;
        }
        // 優先用 DWMWA_EXTENDED_FRAME_BOUNDS 扣除 Win10/11 不可見外框陰影,避免一般最大化視窗誤判
        let mut wr: RECT = std::mem::zeroed();
        let got_dwm = DwmGetWindowAttribute(
            fg,
            DWMWA_EXTENDED_FRAME_BOUNDS as u32,
            &mut wr as *mut RECT as *mut _,
            std::mem::size_of::<RECT>() as u32,
        ) == 0;
        if !got_dwm && GetWindowRect(fg, &mut wr) == 0 {
            return None;
        }
        let win = Rect { left: wr.left, top: wr.top, right: wr.right, bottom: wr.bottom };
        if crate::geometry::covers_monitor(win, monitor) {
            Some(class)
        } else {
            None
        }
    }
}

#[cfg(not(windows))]
pub fn fullscreen_window_on(_monitor: Rect) -> Option<String> {
    None
}

// ---------------- 剪貼簿 ----------------

pub enum ClipRead {
    /// 剪貼簿正被其他程式開著,稍後再試
    Busy,
    /// 不是文字、圖片或檔案、太大,或來源要求不要記錄(密碼管理器等)
    Skip,
    Text(String),
    /// 在檔案總管複製的檔案/資料夾(CF_HDROP)
    Files(Vec<String>),
    /// 剪貼簿已有現成 PNG 資料(Win+Shift+S、瀏覽器複製圖片等)
    ImagePng(Vec<u8>),
    /// 透過 CF_DIB / CF_DIBV5 讀取到的 RGBA 圖片
    ImageRgba { width: u32, height: u32, rgba: Vec<u8> },
}

#[cfg(windows)]
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

#[cfg(windows)]
pub fn clipboard_sequence() -> u32 {
    unsafe { windows_sys::Win32::System::DataExchange::GetClipboardSequenceNumber() }
}

#[cfg(not(windows))]
pub fn clipboard_sequence() -> u32 {
    0
}

/// 讀取剪貼簿的檔案清單、文字或圖片(檔案 → 文字 → 圖片優先,避免把 Excel 儲存格誤記成圖片)。
/// 遵守 Windows 剪貼簿歷史的慣例標記:
/// - ExcludeClipboardContentFromMonitorProcessing / Clipboard Viewer Ignore:不得記錄
/// - CanIncludeInClipboardHistory 值為 0:不得記錄
/// 密碼管理器(Bitwarden、1Password、KeePass 等)會設定這些標記。
#[cfg(windows)]
pub fn read_clipboard() -> ClipRead {
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard, RegisterClipboardFormatW,
    };
    use windows_sys::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};
    use windows_sys::Win32::UI::Shell::DragQueryFileW;
    const CF_BITMAP: u32 = 2;
    const CF_DIB: u32 = 8;
    const CF_UNICODETEXT: u32 = 13;
    const CF_HDROP: u32 = 15;
    const CF_DIBV5: u32 = 17;

    let mut need_dib = false;
    let result = unsafe {
        let exclude = RegisterClipboardFormatW(wide("ExcludeClipboardContentFromMonitorProcessing").as_ptr());
        let ignore = RegisterClipboardFormatW(wide("Clipboard Viewer Ignore").as_ptr());
        let history = RegisterClipboardFormatW(wide("CanIncludeInClipboardHistory").as_ptr());
        let png_fmt = RegisterClipboardFormatW(wide("PNG").as_ptr());
        if (exclude != 0 && IsClipboardFormatAvailable(exclude) != 0)
            || (ignore != 0 && IsClipboardFormatAvailable(ignore) != 0)
        {
            return ClipRead::Skip;
        }
        let has_files = IsClipboardFormatAvailable(CF_HDROP) != 0;
        let has_text = IsClipboardFormatAvailable(CF_UNICODETEXT) != 0;
        let has_png = png_fmt != 0 && IsClipboardFormatAvailable(png_fmt) != 0;
        let has_dib = IsClipboardFormatAvailable(CF_DIBV5) != 0
            || IsClipboardFormatAvailable(CF_DIB) != 0
            || IsClipboardFormatAvailable(CF_BITMAP) != 0;
        if !has_files && !has_text && !has_png && !has_dib {
            return ClipRead::Skip;
        }
        if OpenClipboard(std::ptr::null_mut()) == 0 {
            return ClipRead::Busy;
        }

        let mut result = ClipRead::Skip;
        let mut allowed = true;
        if history != 0 && IsClipboardFormatAvailable(history) != 0 {
            let h = GetClipboardData(history);
            if !h.is_null() {
                let p = GlobalLock(h as _) as *const u32;
                if !p.is_null() {
                    if GlobalSize(h as _) >= 4 && *p == 0 {
                        allowed = false;
                    }
                    GlobalUnlock(h as _);
                }
            }
        }
        if allowed && has_files {
            let h = GetClipboardData(CF_HDROP);
            if !h.is_null() {
                let count = DragQueryFileW(h as _, u32::MAX, std::ptr::null_mut(), 0);
                let mut files = Vec::with_capacity(count as usize);
                for i in 0..count {
                    let len = DragQueryFileW(h as _, i, std::ptr::null_mut(), 0);
                    let mut buf = vec![0u16; len as usize + 1];
                    let got = DragQueryFileW(h as _, i, buf.as_mut_ptr(), len + 1);
                    files.push(String::from_utf16_lossy(&buf[..got as usize]));
                }
                if !files.is_empty() {
                    result = ClipRead::Files(files);
                }
            }
        } else if allowed && has_text {
            let h = GetClipboardData(CF_UNICODETEXT);
            if !h.is_null() {
                let size = GlobalSize(h as _);
                // 太大的內容直接略過,連讀都不讀
                if size <= (crate::cliplogic::MAX_TEXT_BYTES + 2) * 2 {
                    let p = GlobalLock(h as _) as *const u16;
                    if !p.is_null() {
                        let max = size / 2;
                        let mut n = 0;
                        while n < max && *p.add(n) != 0 {
                            n += 1;
                        }
                        let text = String::from_utf16_lossy(std::slice::from_raw_parts(p, n));
                        GlobalUnlock(h as _);
                        result = ClipRead::Text(text);
                    }
                }
            }
        } else if allowed && has_png {
            let h = GetClipboardData(png_fmt);
            if !h.is_null() {
                let size = GlobalSize(h as _);
                if size > 0 && size <= crate::cliplogic::MAX_IMAGE_PNG_BYTES {
                    let p = GlobalLock(h as _) as *const u8;
                    if !p.is_null() {
                        let bytes = std::slice::from_raw_parts(p, size).to_vec();
                        GlobalUnlock(h as _);
                        result = ClipRead::ImagePng(bytes);
                    }
                }
            }
        } else if allowed && has_dib {
            // 關閉原生剪貼簿後改由 arboard 讀取 CF_DIBV5(處理 16/24/32-bit 與各種位元遮罩)
            need_dib = true;
        }
        CloseClipboard();
        result
    };

    if need_dib {
        return match arboard::Clipboard::new().and_then(|mut c| c.get_image()) {
            Ok(img) => {
                let (w, h) = (img.width as u32, img.height as u32);
                if crate::cliplogic::valid_image_dims(w, h) {
                    ClipRead::ImageRgba { width: w, height: h, rgba: img.bytes.into_owned() }
                } else {
                    ClipRead::Skip
                }
            }
            Err(arboard::Error::ClipboardOccupied) => ClipRead::Busy,
            Err(_) => ClipRead::Skip,
        };
    }
    result
}

#[cfg(not(windows))]
pub fn read_clipboard() -> ClipRead {
    ClipRead::Skip
}

/// 把多個檔案/資料夾放到剪貼簿(CF_HDROP),之後在檔案總管按 Ctrl+V 即可一次貼上。
/// 同時設定 Preferred DropEffect = 複製,確保貼上是複製而不是搬移(即使原本是用 Ctrl+X)。
/// `owner`:剪貼簿擁有者視窗(以 NULL 開啟剪貼簿時 SetClipboardData 可能失敗)。
#[cfg(windows)]
pub fn set_clipboard_files(owner: windows_sys::Win32::Foundation::HWND, paths: &[String]) -> Result<(), String> {
    use windows_sys::Win32::Foundation::{GlobalFree, POINT};
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, RegisterClipboardFormatW, SetClipboardData,
    };
    use windows_sys::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE, GMEM_ZEROINIT};
    use windows_sys::Win32::UI::Shell::DROPFILES;
    const CF_HDROP: u32 = 15;
    const DROPEFFECT_COPY: u32 = 1;

    if paths.is_empty() {
        return Err("沒有可複製的檔案".into());
    }
    // 路徑清單:每個以 NUL 結尾,最後再多一個 NUL
    let mut wide: Vec<u16> = Vec::new();
    for p in paths {
        wide.extend(p.encode_utf16());
        wide.push(0);
    }
    wide.push(0);

    unsafe {
        let header = std::mem::size_of::<DROPFILES>();
        let hdrop = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, header + wide.len() * 2);
        if hdrop.is_null() {
            return Err("記憶體不足".into());
        }
        let base = GlobalLock(hdrop) as *mut u8;
        if base.is_null() {
            GlobalFree(hdrop);
            return Err("記憶體不足".into());
        }
        let df = base as *mut DROPFILES;
        (*df).pFiles = header as u32;
        (*df).pt = POINT { x: 0, y: 0 };
        (*df).fNC = 0;
        (*df).fWide = 1;
        std::ptr::copy_nonoverlapping(wide.as_ptr() as *const u8, base.add(header), wide.len() * 2);
        GlobalUnlock(hdrop);

        let effect = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, 4);
        if !effect.is_null() {
            let p = GlobalLock(effect) as *mut u32;
            if !p.is_null() {
                *p = DROPEFFECT_COPY;
                GlobalUnlock(effect);
            }
        }

        // 剪貼簿可能被其他程式短暫占用:重試幾次
        let mut opened = false;
        for _ in 0..10 {
            if OpenClipboard(owner) != 0 {
                opened = true;
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(30));
        }
        if !opened {
            GlobalFree(hdrop);
            if !effect.is_null() {
                GlobalFree(effect);
            }
            return Err("剪貼簿被其他程式占用,請再試一次".into());
        }
        EmptyClipboard();
        // 成功後記憶體歸系統所有,不能再釋放;失敗才自行釋放
        let ok = !SetClipboardData(CF_HDROP, hdrop as _).is_null();
        if !ok {
            GlobalFree(hdrop);
        }
        if !effect.is_null() {
            let fmt = RegisterClipboardFormatW(wide_str("Preferred DropEffect").as_ptr());
            if fmt == 0 || SetClipboardData(fmt, effect as _).is_null() {
                GlobalFree(effect);
            }
        }
        CloseClipboard();
        if ok { Ok(()) } else { Err("無法寫入剪貼簿".into()) }
    }
}

#[cfg(windows)]
fn wide_str(s: &str) -> Vec<u16> {
    wide(s)
}

#[cfg(not(windows))]
pub fn set_clipboard_files(_owner: isize, _paths: &[String]) -> Result<(), String> {
    Err("目前平台不支援".into())
}

/// 同時寫入 PNG(保留完整透明通道,PowerPoint / Google Slides / Chrome / Word 優先讀取)
/// 與 CF_DIB(相容傳統 Win32 程式)到剪貼簿。
#[cfg(windows)]
pub fn set_clipboard_png_and_dib(png: &[u8], width: u32, height: u32, rgba: &[u8]) -> Result<(), String> {
    use windows_sys::Win32::Foundation::GlobalFree;
    use windows_sys::Win32::Graphics::Gdi::{BITMAPINFOHEADER, BI_RGB};
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, RegisterClipboardFormatW, SetClipboardData,
    };
    use windows_sys::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
    const CF_DIB: u32 = 8;

    let pixel_bytes = (width as usize).checked_mul(height as usize).and_then(|n| n.checked_mul(4)).ok_or("圖片尺寸溢位")?;
    if rgba.len() != pixel_bytes || png.is_empty() {
        return Err("無效的圖片資料".into());
    }
    let header_size = std::mem::size_of::<BITMAPINFOHEADER>();
    let dib_size = header_size.checked_add(pixel_bytes).ok_or("圖片尺寸溢位")?;

    unsafe {
        // 準備 PNG HGLOBAL
        let h_png = GlobalAlloc(GMEM_MOVEABLE, png.len());
        if h_png.is_null() {
            return Err("無法配置剪貼簿記憶體".into());
        }
        let p_png = GlobalLock(h_png) as *mut u8;
        if p_png.is_null() {
            GlobalFree(h_png);
            return Err("無法鎖定剪貼簿記憶體".into());
        }
        std::ptr::copy_nonoverlapping(png.as_ptr(), p_png, png.len());
        GlobalUnlock(h_png);

        // 準備 CF_DIB(32-bit bottom-up BGRA,透明處先白底混合供不支援 alpha 的舊程式顯示)
        let h_dib = GlobalAlloc(GMEM_MOVEABLE, dib_size);
        if h_dib.is_null() {
            GlobalFree(h_png);
            return Err("無法配置剪貼簿記憶體".into());
        }
        let p_dib = GlobalLock(h_dib) as *mut u8;
        if p_dib.is_null() {
            GlobalFree(h_png);
            GlobalFree(h_dib);
            return Err("無法鎖定剪貼簿記憶體".into());
        }
        let mut bih: BITMAPINFOHEADER = std::mem::zeroed();
        bih.biSize = header_size as u32;
        bih.biWidth = width as i32;
        bih.biHeight = height as i32; // 正值 = bottom-up
        bih.biPlanes = 1;
        bih.biBitCount = 32;
        bih.biCompression = BI_RGB;
        bih.biSizeImage = pixel_bytes as u32;
        std::ptr::copy_nonoverlapping(&bih as *const BITMAPINFOHEADER as *const u8, p_dib, header_size);

        let dst_pixels = std::slice::from_raw_parts_mut(p_dib.add(header_size), pixel_bytes);
        let row_bytes = (width as usize) * 4;
        for y in 0..(height as usize) {
            let src_row = &rgba[(height as usize - 1 - y) * row_bytes..][..row_bytes];
            let dst_row = &mut dst_pixels[y * row_bytes..][..row_bytes];
            for (s, d) in src_row.chunks_exact(4).zip(dst_row.chunks_exact_mut(4)) {
                let a = s[3] as u16;
                let inv = 255 - a;
                let r = ((s[0] as u16 * a + 255 * inv + 127) / 255) as u8;
                let g = ((s[1] as u16 * a + 255 * inv + 127) / 255) as u8;
                let b = ((s[2] as u16 * a + 255 * inv + 127) / 255) as u8;
                d[0] = b;
                d[1] = g;
                d[2] = r;
                d[3] = 255;
            }
        }
        GlobalUnlock(h_dib);

        let mut opened = false;
        for _ in 0..10 {
            if OpenClipboard(std::ptr::null_mut()) != 0 {
                opened = true;
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(30));
        }
        if !opened {
            GlobalFree(h_png);
            GlobalFree(h_dib);
            return Err("剪貼簿被其他程式占用,請再試一次".into());
        }
        EmptyClipboard();
        let png_fmt = RegisterClipboardFormatW(wide("PNG").as_ptr());
        let ok_png = png_fmt != 0 && !SetClipboardData(png_fmt, h_png as _).is_null();
        if !ok_png {
            GlobalFree(h_png);
        }
        let ok_dib = !SetClipboardData(CF_DIB, h_dib as _).is_null();
        if !ok_dib {
            GlobalFree(h_dib);
        }
        CloseClipboard();
        if ok_png || ok_dib { Ok(()) } else { Err("無法寫入剪貼簿".into()) }
    }
}

#[cfg(not(windows))]
pub fn set_clipboard_png_and_dib(_png: &[u8], width: u32, height: u32, rgba: &[u8]) -> Result<(), String> {
    crate::actions::with_clipboard(|c| {
        c.set_image(arboard::ImageData {
            width: width as usize,
            height: height as usize,
            bytes: std::borrow::Cow::Borrowed(rgba),
        })
    })
}

// ---------------- 檔案操作(截圖右鍵選單) ----------------

/// 在檔案總管開啟所在資料夾並選取該檔案。
/// 用 raw_arg 原樣傳入 `/select,"路徑"`,避免路徑含空白或逗號時被錯誤拆開。
#[cfg(windows)]
pub fn reveal_in_explorer(path: &str) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    std::process::Command::new("explorer")
        .raw_arg(format!("/select,\"{path}\""))
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("無法開啟檔案總管:{e}"))
}

/// 用預設程式開啟(與在檔案總管雙擊相同)。
#[cfg(windows)]
pub fn shell_open(path: &str) -> Result<(), String> {
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    let r = unsafe {
        ShellExecuteW(std::ptr::null_mut(), wide("open").as_ptr(), wide(path).as_ptr(), std::ptr::null(), std::ptr::null(), SW_SHOWNORMAL)
    };
    // 回傳值大於 32 表示成功
    if r as isize > 32 { Ok(()) } else { Err("找不到可以開啟這個檔案的程式".into()) }
}

/// 啟動 Windows 內建截圖工具(等同 Win+Shift+S)。
/// 優先呼叫 `ms-screenclip:`(Win10 1809+ / Win11 原生截圖覆蓋層);
/// 若精簡版系統未註冊該協定,則退回經典 `SnippingTool.exe /clip`。
/// 須於已初始化 STA COM 的主執行緒呼叫 `ShellExecuteW`,確保 UWP URI 正常啟動。
#[cfg(windows)]
pub fn launch_windows_screenshot() -> Result<(), String> {
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    let open = wide("open");
    let r = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            open.as_ptr(),
            wide("ms-screenclip:").as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    if r as isize > 32 {
        return Ok(());
    }
    let fallback = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            open.as_ptr(),
            wide("SnippingTool.exe").as_ptr(),
            wide("/clip").as_ptr(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    if fallback as isize > 32 {
        Ok(())
    } else {
        Err("無法啟動 Windows 內建截圖工具，請確認系統已安裝「剪取工具」".into())
    }
}

/// 移到資源回收筒(可復原),不顯示系統確認或進度視窗。
#[cfg(windows)]
pub fn move_to_recycle_bin(path: &str) -> Result<(), String> {
    use windows_sys::Win32::UI::Shell::{SHFileOperationW, SHFILEOPSTRUCTW};
    const FO_DELETE: u32 = 3;
    const FOF_SILENT: u16 = 0x0004;
    const FOF_NOCONFIRMATION: u16 = 0x0010;
    const FOF_ALLOWUNDO: u16 = 0x0040;
    const FOF_NOERRORUI: u16 = 0x0400;
    // pFrom 必須以兩個 NUL 結尾
    let mut from: Vec<u16> = path.encode_utf16().collect();
    from.extend([0, 0]);
    let mut op: SHFILEOPSTRUCTW = unsafe { std::mem::zeroed() };
    op.wFunc = FO_DELETE;
    op.pFrom = from.as_ptr();
    op.fFlags = FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI;
    let rc = unsafe { SHFileOperationW(&mut op) };
    if rc != 0 || op.fAnyOperationsAborted != 0 {
        return Err(format!("無法刪除(錯誤碼 {rc}),檔案可能正在被其他程式使用"));
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn reveal_in_explorer(_path: &str) -> Result<(), String> { Err("目前平台不支援".into()) }
#[cfg(not(windows))]
pub fn shell_open(_path: &str) -> Result<(), String> { Err("目前平台不支援".into()) }
#[cfg(not(windows))]
pub fn launch_windows_screenshot() -> Result<(), String> { Err("目前平台不支援啟動 Windows 內建截圖".into()) }
#[cfg(not(windows))]
pub fn move_to_recycle_bin(_path: &str) -> Result<(), String> { Err("目前平台不支援".into()) }

/// 取得本機日期時間(釘選動態變數用)。Windows 使用 GetLocalTime 遵循系統時區與夏令時間。
#[cfg(windows)]
pub fn local_now() -> crate::cliplogic::LocalNow {
    use windows_sys::Win32::Foundation::SYSTEMTIME;
    use windows_sys::Win32::System::SystemInformation::GetLocalTime;
    unsafe {
        let mut st: SYSTEMTIME = std::mem::zeroed();
        GetLocalTime(&mut st);
        crate::cliplogic::LocalNow {
            year: st.wYear,
            month: st.wMonth as u8,
            day: st.wDay as u8,
            weekday: (st.wDayOfWeek % 7) as u8,
            hour: st.wHour as u8,
            minute: st.wMinute as u8,
            second: st.wSecond as u8,
        }
    }
}

#[cfg(not(windows))]
pub fn local_now() -> crate::cliplogic::LocalNow {
    use std::time::{SystemTime, UNIX_EPOCH};
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) as i64;
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let hour = (rem / 3600) as u8;
    let minute = ((rem % 3600) / 60) as u8;
    let second = (rem % 60) as u8;
    // 1970-01-01 為星期四 (4)
    let weekday = ((days + 4).rem_euclid(7)) as u8;
    // Howard Hinnant civil_from_days
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = (doy - (153 * mp + 2) / 5 + 1) as u8;
    let month = (if mp < 10 { mp + 3 } else { mp - 9 }) as u8;
    let year = (y + if month <= 2 { 1 } else { 0 }) as u16;
    crate::cliplogic::LocalNow { year, month, day, weekday, hour, minute, second }
}
