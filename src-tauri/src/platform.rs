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

/// 前景是否有全螢幕程式(遊戲、簡報、全螢幕影片)。查詢失敗時視為否。
#[cfg(windows)]
pub fn fullscreen_app_active() -> bool {
    use windows_sys::Win32::UI::Shell::{
        SHQueryUserNotificationState, QUNS_BUSY, QUNS_PRESENTATION_MODE,
        QUNS_RUNNING_D3D_FULL_SCREEN,
    };
    unsafe {
        let mut state = 0;
        if SHQueryUserNotificationState(&mut state) != 0 {
            return false;
        }
        state == QUNS_BUSY
            || state == QUNS_RUNNING_D3D_FULL_SCREEN
            || state == QUNS_PRESENTATION_MODE
    }
}

#[cfg(not(windows))]
pub fn fullscreen_app_active() -> bool {
    false
}

// ---------------- 剪貼簿 ----------------

pub enum ClipRead {
    /// 剪貼簿正被其他程式開著,稍後再試
    Busy,
    /// 不是文字、太大,或來源要求不要記錄(密碼管理器等)
    Skip,
    Text(String),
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

/// 讀取剪貼簿文字。遵守 Windows 剪貼簿歷史的慣例標記:
/// - ExcludeClipboardContentFromMonitorProcessing / Clipboard Viewer Ignore:不得記錄
/// - CanIncludeInClipboardHistory 值為 0:不得記錄
/// 密碼管理器(Bitwarden、1Password、KeePass 等)會設定這些標記。
#[cfg(windows)]
pub fn read_clipboard_text() -> ClipRead {
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard, RegisterClipboardFormatW,
    };
    use windows_sys::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};
    const CF_UNICODETEXT: u32 = 13;

    unsafe {
        let exclude = RegisterClipboardFormatW(wide("ExcludeClipboardContentFromMonitorProcessing").as_ptr());
        let ignore = RegisterClipboardFormatW(wide("Clipboard Viewer Ignore").as_ptr());
        let history = RegisterClipboardFormatW(wide("CanIncludeInClipboardHistory").as_ptr());
        if (exclude != 0 && IsClipboardFormatAvailable(exclude) != 0)
            || (ignore != 0 && IsClipboardFormatAvailable(ignore) != 0)
            || IsClipboardFormatAvailable(CF_UNICODETEXT) == 0
        {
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
        if allowed {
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
        }
        CloseClipboard();
        result
    }
}

#[cfg(not(windows))]
pub fn read_clipboard_text() -> ClipRead {
    ClipRead::Skip
}

#[cfg(windows)]
pub fn foreground_window() -> isize {
    unsafe { windows_sys::Win32::UI::WindowsAndMessaging::GetForegroundWindow() as isize }
}

#[cfg(not(windows))]
pub fn foreground_window() -> isize {
    0
}

/// 對目前的前景視窗送出 Ctrl+V。
#[cfg(windows)]
pub fn send_ctrl_v() {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_CONTROL,
    };
    const VK_V: u16 = 0x56;
    let key = |vk: u16, up: bool| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: if up { KEYEVENTF_KEYUP } else { 0 }, time: 0, dwExtraInfo: 0 },
        },
    };
    let inputs = [key(VK_CONTROL, false), key(VK_V, false), key(VK_V, true), key(VK_CONTROL, true)];
    unsafe {
        SendInput(inputs.len() as u32, inputs.as_ptr(), std::mem::size_of::<INPUT>() as i32);
    }
}

#[cfg(not(windows))]
pub fn send_ctrl_v() {}
