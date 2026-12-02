//! 螢幕取色的純邏輯:色碼格式、放大鏡面板的尺寸與位置(與平台無關,可單元測試)。

use crate::geometry::Rect;

/// `#4CC2FF` 格式(大寫)
pub fn hex(r: u8, g: u8, b: u8) -> String {
    format!("#{r:02X}{g:02X}{b:02X}")
}

/// 放大鏡取樣的格數(奇數,中間那格就是游標所在的像素)
pub const SAMPLE: i32 = 15;

/// 放大鏡面板的尺寸(實體像素),依螢幕縮放比例換算
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PanelLayout {
    pub scale: f64,
    /// 每個像素放大後的邊長
    pub cell: i32,
    pub pad: i32,
    /// 放大區邊長 = SAMPLE × cell
    pub mag: i32,
    /// 色碼、RGB、操作說明三行文字的行高
    pub line: i32,
    pub w: i32,
    pub h: i32,
    /// 面板與游標的距離
    pub gap: i32,
}

impl PanelLayout {
    pub fn new(scale: f64) -> Self {
        let scale = if scale.is_finite() && scale > 0.0 { scale.clamp(0.5, 4.0) } else { 1.0 };
        let px = |v: f64| ((v * scale).round() as i32).max(1);
        let cell = px(9.0).max(4);
        let pad = px(8.0);
        let mag = SAMPLE * cell;
        let line = px(19.0);
        let w = mag + pad * 2;
        let h = pad + mag + pad + line * 3 + pad / 2;
        Self { scale, cell, pad, mag, line, w, h, gap: px(18.0) }
    }
}

/// 面板位置:預設在游標右下方;超出游標所在螢幕就翻到另一側,最後確保整個面板留在螢幕內。
pub fn panel_rect(cursor: (i32, i32), bounds: Rect, w: i32, h: i32, gap: i32) -> Rect {
    let (cx, cy) = cursor;
    let mut left = cx + gap;
    if left + w > bounds.right {
        left = cx - gap - w;
    }
    let mut top = cy + gap;
    if top + h > bounds.bottom {
        top = cy - gap - h;
    }
    // 螢幕比面板還小時 max 會小於 min,先取較大者避免 clamp 失敗
    left = left.clamp(bounds.left, (bounds.right - w).max(bounds.left));
    top = top.clamp(bounds.top, (bounds.bottom - h).max(bounds.top));
    Rect { left, top, right: left + w, bottom: top + h }
}

/// 兩個矩形是否有重疊(用來判斷重繪範圍是否需要畫面板)
pub fn intersects(a: Rect, b: Rect) -> bool {
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREEN: Rect = Rect { left: 0, top: 0, right: 1920, bottom: 1080 };

    #[test]
    fn hex_format() {
        assert_eq!(hex(76, 194, 255), "#4CC2FF");
        assert_eq!(hex(0, 0, 0), "#000000");
        assert_eq!(hex(255, 15, 1), "#FF0F01");
    }

    #[test]
    fn layout_scales() {
        let a = PanelLayout::new(1.0);
        assert_eq!((a.cell, a.mag, a.w), (9, 135, 151));
        let b = PanelLayout::new(1.5);
        assert!(b.w > a.w && b.h > a.h);
        assert_eq!(b.mag, SAMPLE * b.cell);
        // 異常的縮放值退回 1.0
        assert_eq!(PanelLayout::new(f64::NAN), a);
        assert_eq!(PanelLayout::new(0.0), a);
    }

    #[test]
    fn panel_default_bottom_right() {
        let r = panel_rect((100, 100), SCREEN, 150, 200, 18);
        assert_eq!(r, Rect { left: 118, top: 118, right: 268, bottom: 318 });
    }

    #[test]
    fn panel_flips_near_edges() {
        // 靠右:翻到游標左邊
        let r = panel_rect((1900, 100), SCREEN, 150, 200, 18);
        assert_eq!((r.left, r.right), (1900 - 18 - 150, 1900 - 18));
        // 靠下:翻到游標上方
        let r = panel_rect((100, 1070), SCREEN, 150, 200, 18);
        assert_eq!((r.top, r.bottom), (1070 - 18 - 200, 1070 - 18));
        // 右下角:兩個方向都翻
        let r = panel_rect((1919, 1079), SCREEN, 150, 200, 18);
        assert!(r.right <= 1919 && r.bottom <= 1079);
    }

    #[test]
    fn panel_stays_on_cursor_monitor() {
        // 第二個螢幕在主螢幕左邊(負座標)
        let left_screen = Rect { left: -1280, top: 0, right: 0, bottom: 1024 };
        let r = panel_rect((-10, 500), left_screen, 150, 200, 18);
        assert!(r.left >= left_screen.left && r.right <= left_screen.right);
        // 螢幕比面板還小也不會失敗
        let tiny = Rect { left: 0, top: 0, right: 100, bottom: 100 };
        let r = panel_rect((50, 50), tiny, 150, 200, 18);
        assert_eq!((r.left, r.top), (0, 0));
    }

    #[test]
    fn rect_intersection() {
        let a = Rect { left: 0, top: 0, right: 10, bottom: 10 };
        assert!(intersects(a, Rect { left: 9, top: 9, right: 20, bottom: 20 }));
        assert!(!intersects(a, Rect { left: 10, top: 0, right: 20, bottom: 10 })); // 只碰到邊
    }
}
