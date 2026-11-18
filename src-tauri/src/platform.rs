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

/// Win11 22H2+ 的系統層級 Acrylic(DWMSBT_TRANSIENTWINDOW,專為彈出視窗/浮出面板設計)。
/// 舊式 SetWindowCompositionAttribute 的 Acrylic 在視窗未取得焦點時會退化成純色,
/// 而我們的視窗刻意從不取得焦點;系統層級的 transient 材質不依賴焦點狀態。
/// 不支援(Win10、Win11 21H2)時回傳 false,由呼叫端退回舊式做法。
#[cfg(windows)]
pub fn apply_system_backdrop(hwnd: windows_sys::Win32::Foundation::HWND, dark: bool) -> bool {
    use windows_sys::Win32::Graphics::Dwm::{DwmExtendFrameIntoClientArea, DwmSetWindowAttribute};
    use windows_sys::Win32::UI::Controls::MARGINS;
    const DWMWA_USE_IMMERSIVE_DARK_MODE: u32 = 20;
    const DWMWA_SYSTEMBACKDROP_TYPE: u32 = 38;
    const DWMSBT_TRANSIENTWINDOW: i32 = 3;
    unsafe {
        let dark_flag: i32 = dark as i32;
        DwmSetWindowAttribute(
            hwnd,
            DWMWA_USE_IMMERSIVE_DARK_MODE,
            &dark_flag as *const i32 as *const _,
            std::mem::size_of::<i32>() as u32,
        );
        let kind = DWMSBT_TRANSIENTWINDOW;
        let hr = DwmSetWindowAttribute(
            hwnd,
            DWMWA_SYSTEMBACKDROP_TYPE,
            &kind as *const i32 as *const _,
            std::mem::size_of::<i32>() as u32,
        );
        if hr != 0 {
            return false;
        }
        // 讓材質延伸到整個客戶區,WebView 的透明區域才會透出
        let margins = MARGINS { cxLeftWidth: -1, cxRightWidth: -1, cyTopHeight: -1, cyBottomHeight: -1 };
        DwmExtendFrameIntoClientArea(hwnd, &margins);
        true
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
