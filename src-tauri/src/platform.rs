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
