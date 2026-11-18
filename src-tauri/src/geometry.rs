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
}
