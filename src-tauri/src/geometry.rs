//! 與平台無關的熱區幾何判斷(實體像素座標)。

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Rect {
    pub left: i32,
    pub top: i32,
    pub right: i32,  // 不含
    pub bottom: i32, // 不含
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Corner {
    TopLeft,
    TopRight,
    BottomLeft,
    BottomRight,
}

/// 游標是否位於 `monitor` 的指定角落 `edge` 像素範圍內。
/// 游標被系統限制在螢幕內,最大座標為 right-1 / bottom-1,故用 `>= right - edge`。
pub fn in_corner(x: i32, y: i32, monitor: Rect, corner: Corner, edge: i32) -> bool {
    let near_left = x < monitor.left + edge;
    let near_right = x >= monitor.right - edge;
    let near_top = y < monitor.top + edge;
    let near_bottom = y >= monitor.bottom - edge;
    match corner {
        Corner::TopLeft => near_left && near_top,
        Corner::TopRight => near_right && near_top,
        Corner::BottomLeft => near_left && near_bottom,
        Corner::BottomRight => near_right && near_bottom,
    }
}


impl Rect {
    pub fn width(&self) -> i32 { self.right - self.left }
    pub fn height(&self) -> i32 { self.bottom - self.top }

    pub fn contains(&self, x: i32, y: i32) -> bool {
        x >= self.left && x < self.right && y >= self.top && y < self.bottom
    }

    pub fn union(&self, o: Rect) -> Rect {
        Rect {
            left: self.left.min(o.left),
            top: self.top.min(o.top),
            right: self.right.max(o.right),
            bottom: self.bottom.max(o.bottom),
        }
    }

    pub fn inflate(&self, n: i32) -> Rect {
        Rect { left: self.left - n, top: self.top - n, right: self.right + n, bottom: self.bottom + n }
    }
}

/// 熱區本身的矩形(實體像素),用於「彈出後游標仍在熱區視為未離開」。
pub fn corner_zone(monitor: Rect, corner: Corner, edge: i32) -> Rect {
    let (l, r) = match corner {
        Corner::TopLeft | Corner::BottomLeft => (monitor.left, monitor.left + edge),
        _ => (monitor.right - edge, monitor.right),
    };
    let (t, b) = match corner {
        Corner::TopLeft | Corner::TopRight => (monitor.top, monitor.top + edge),
        _ => (monitor.bottom - edge, monitor.bottom),
    };
    Rect { left: l, top: t, right: r, bottom: b }
}

/// 在工作區的指定角落放置 w x h 的視窗(含邊距),回傳其矩形。
/// 視窗過大時會縮小以容納於工作區。
pub fn place_in_corner(work: Rect, corner: Corner, w: i32, h: i32, margin: i32) -> Rect {
    let w = w.min(work.width() - 2 * margin).max(1);
    let h = h.min(work.height() - 2 * margin).max(1);
    let left = match corner {
        Corner::TopLeft | Corner::BottomLeft => work.left + margin,
        _ => work.right - margin - w,
    };
    let top = match corner {
        Corner::TopLeft | Corner::TopRight => work.top + margin,
        _ => work.bottom - margin - h,
    };
    Rect { left, top, right: left + w, bottom: top + h }
}

/// 判斷視窗矩形是否完整蓋住指定螢幕(用於判斷游標所在螢幕上是否有全螢幕程式)。
/// 刻意不放寬容差:自動隱藏工作列會保留 1~2px 邊界,確保一般最大化視窗不會被誤判為全螢幕。
pub fn covers_monitor(win: Rect, monitor: Rect) -> bool {
    win.width() > 0
        && win.height() > 0
        && monitor.width() > 0
        && monitor.height() > 0
        && win.left <= monitor.left
        && win.top <= monitor.top
        && win.right >= monitor.right
        && win.bottom >= monitor.bottom
}

/// 桌面與工作列本身覆蓋整個螢幕,但不是全螢幕程式(例如按 Win+D 時前景會是 Progman/WorkerW)。
pub fn is_shell_desktop_class(class: &str) -> bool {
    matches!(
        class,
        "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd"
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const M: Rect = Rect { left: 0, top: 0, right: 1920, bottom: 1080 };

    #[test]
    fn bottom_right_hit() {
        assert!(in_corner(1919, 1079, M, Corner::BottomRight, 5));
        assert!(in_corner(1915, 1075, M, Corner::BottomRight, 5));
        assert!(!in_corner(1914, 1079, M, Corner::BottomRight, 5));
        assert!(!in_corner(1919, 1074, M, Corner::BottomRight, 5));
    }

    #[test]
    fn secondary_monitor_with_offset() {
        let m2 = Rect { left: 1920, top: -200, right: 3840, bottom: 880 };
        assert!(in_corner(3839, 879, m2, Corner::BottomRight, 5));
        assert!(!in_corner(1919, 879, m2, Corner::BottomRight, 5));
    }

    #[test]
    fn other_corners() {
        assert!(in_corner(0, 0, M, Corner::TopLeft, 5));
        assert!(in_corner(1919, 0, M, Corner::TopRight, 5));
        assert!(in_corner(0, 1079, M, Corner::BottomLeft, 5));
    }

    #[test]
    fn place_bottom_right_in_work_area() {
        let work = Rect { left: 0, top: 0, right: 1920, bottom: 1040 };
        let r = place_in_corner(work, Corner::BottomRight, 420, 560, 12);
        assert_eq!(r, Rect { left: 1488, top: 468, right: 1908, bottom: 1028 });
    }

    #[test]
    fn place_shrinks_when_too_big() {
        let work = Rect { left: 0, top: 0, right: 800, bottom: 400 };
        let r = place_in_corner(work, Corner::BottomRight, 420, 560, 12);
        assert_eq!(r.height(), 376);
        assert!(r.top >= 12);
    }

    #[test]
    fn leave_region_covers_path_from_corner() {
        let monitor = Rect { left: 0, top: 0, right: 1920, bottom: 1080 };
        let work = Rect { left: 0, top: 0, right: 1920, bottom: 1040 };
        let win = place_in_corner(work, Corner::BottomRight, 420, 560, 12);
        let region = win.union(corner_zone(monitor, Corner::BottomRight, 5));
        assert!(region.contains(1919, 1079)); // 熱區
        assert!(region.contains(1700, 1060)); // 工作列上、熱區與視窗之間
        assert!(!region.contains(100, 100));
    }

    #[test]
    fn covers_monitor_distinguishes_fullscreen_from_maximized_and_other_monitors() {
        let m1 = Rect { left: 0, top: 0, right: 1920, bottom: 1080 };
        let m2 = Rect { left: 1920, top: 0, right: 3840, bottom: 1080 };
        // 真正全螢幕蓋住主螢幕
        assert!(covers_monitor(m1, m1));
        assert!(covers_monitor(Rect { left: -1, top: -1, right: 1921, bottom: 1081 }, m1));
        // 副螢幕全螢幕不應影響主螢幕
        assert!(!covers_monitor(m2, m1));
        assert!(covers_monitor(m2, m2));
        // 一般最大化視窗(含工作列或自動隱藏工作列留 1~2px)不算全螢幕
        assert!(!covers_monitor(Rect { left: 0, top: 0, right: 1920, bottom: 1040 }, m1));
        assert!(!covers_monitor(Rect { left: 0, top: 0, right: 1920, bottom: 1078 }, m1));
        assert!(!covers_monitor(Rect { left: 0, top: 0, right: 1920, bottom: 1079 }, m1));
    }

    #[test]
    fn shell_desktop_classes_excluded() {
        assert!(is_shell_desktop_class("Progman"));
        assert!(is_shell_desktop_class("WorkerW"));
        assert!(is_shell_desktop_class("Shell_TrayWnd"));
        assert!(is_shell_desktop_class("Shell_SecondaryTrayWnd"));
        assert!(!is_shell_desktop_class("Chrome_WidgetWin_1"));
    }
}
