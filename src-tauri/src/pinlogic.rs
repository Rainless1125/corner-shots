//! 螢幕釘選浮窗的純邏輯幾何計算（尺寸、縮放、置中與階梯錯開位置）。
//! 完全不依賴 Tauri 或 Win32，可跨平台單元測試。

use crate::geometry::Rect;

pub const MIN_ZOOM: f64 = 0.25;
pub const MAX_ZOOM: f64 = 4.0;
/// 浮窗最小尺寸（邏輯像素），確保極小截圖仍容易拖曳與操作右鍵選單
const MIN_EDGE: f64 = 96.0;
/// 初始開啟時最多佔工作區寬高的 65%，避免整張 4K 截圖一次蓋滿螢幕
const INITIAL_MAX_RATIO: f64 = 0.65;
/// 滾輪放大時最多佔工作區寬高的 92%
const RESIZE_MAX_RATIO: f64 = 0.92;
/// 同時釘選多張時的階梯錯開距離（邏輯像素）
const CASCADE_STEP: f64 = 28.0;
const CASCADE_WRAP: usize = 6;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PinGeometry {
    /// 100% 原始邏輯寬度（已依螢幕 DPI 換算，使截圖與實際畫面等大）
    pub base_w: f64,
    pub base_h: f64,
    /// 實際套用的邏輯視窗寬高
    pub width: f64,
    pub height: f64,
    /// 對應基準尺寸的縮放倍率
    pub zoom: f64,
}

/// 計算釘選浮窗的初始邏輯尺寸與 100% 基準大小。
pub fn initial_pin_geometry(
    img_w: u32,
    img_h: u32,
    work: Rect,
    dpi_scale: f64,
) -> PinGeometry {
    let scale = if dpi_scale.is_finite() && dpi_scale > 0.25 { dpi_scale } else { 1.0 };
    let base_w = (img_w.max(1) as f64 / scale).max(1.0);
    let base_h = (img_h.max(1) as f64 / scale).max(1.0);
    let work_w = (work.width().max(320) as f64) / scale;
    let work_h = (work.height().max(240) as f64) / scale;
    let max_w = (work_w * INITIAL_MAX_RATIO).max(MIN_EDGE);
    let max_h = (work_h * INITIAL_MAX_RATIO).max(MIN_EDGE);

    let mut zoom = 1.0_f64;
    if base_w > max_w || base_h > max_h {
        zoom = (max_w / base_w).min(max_h / base_h);
    }
    // 極小圖稍微放大到可舒適拖曳的最小尺寸（但不超過 4x）
    let min_needed = (MIN_EDGE / base_w).max(MIN_EDGE / base_h);
    if base_w * zoom < MIN_EDGE && base_h * zoom < MIN_EDGE {
        zoom = zoom.max(min_needed.min(MAX_ZOOM));
    }
    let zoom = zoom.clamp(MIN_ZOOM, MAX_ZOOM);
    let width = (base_w * zoom).round().max(MIN_EDGE);
    let height = (base_h * zoom).round().max(MIN_EDGE);
    PinGeometry { base_w, base_h, width, height, zoom }
}

/// 計算滾輪縮放後的邏輯寬高與實際有效倍率（維持等比、限制最小與最大邊界）。
pub fn scaled_pin_size(
    base_w: f64,
    base_h: f64,
    want_zoom: f64,
    work: Rect,
    dpi_scale: f64,
) -> (f64, f64, f64) {
    let scale = if dpi_scale.is_finite() && dpi_scale > 0.25 { dpi_scale } else { 1.0 };
    let bw = base_w.max(1.0);
    let bh = base_h.max(1.0);
    let max_w = ((work.width().max(320) as f64) / scale * RESIZE_MAX_RATIO).max(MIN_EDGE);
    let max_h = ((work.height().max(240) as f64) / scale * RESIZE_MAX_RATIO).max(MIN_EDGE);

    let max_fit = (max_w / bw).min(max_h / bh).max(MIN_ZOOM);
    let min_fit = (MIN_EDGE / bw.max(bh)).min(1.0);
    let lo = MIN_ZOOM.max(min_fit).min(max_fit);
    let hi = MAX_ZOOM.min(max_fit).max(lo);
    let zoom = want_zoom.clamp(lo, hi);

    let w = (bw * zoom).round().clamp(MIN_EDGE.min(max_w), max_w);
    let h = (bh * zoom).round().clamp(MIN_EDGE.min(max_h), max_h);
    (w, h, zoom)
}

/// 計算新釘選浮窗的初始位置（實體像素）：在目前工作區置中並依序微幅錯開，且確保完全留在工作區內。
pub fn place_pin_initial(
    win_w_logical: f64,
    win_h_logical: f64,
    work: Rect,
    dpi_scale: f64,
    cascade_index: usize,
) -> (i32, i32) {
    let scale = if dpi_scale.is_finite() && dpi_scale > 0.25 { dpi_scale } else { 1.0 };
    let pw = (win_w_logical * scale).round() as i32;
    let ph = (win_h_logical * scale).round() as i32;
    let step = (CASCADE_STEP * scale).round() as i32;
    let offset = (cascade_index % CASCADE_WRAP) as i32 * step;

    let cx = work.left + (work.width() - pw) / 2 + offset;
    let cy = work.top + (work.height() - ph) / 2 + offset;
    clamp_pos(cx, cy, pw, ph, work)
}

/// 縮放既有浮窗時以原本中心點為基準維持置中，並限制在工作區邊界內不飛出螢幕。
pub fn recenter_after_resize(
    cur_x: i32,
    cur_y: i32,
    cur_w: i32,
    cur_h: i32,
    new_w: i32,
    new_h: i32,
    work: Rect,
) -> (i32, i32) {
    let nx = cur_x + (cur_w - new_w) / 2;
    let ny = cur_y + (cur_h - new_h) / 2;
    clamp_pos(nx, ny, new_w, new_h, work)
}

fn clamp_pos(x: i32, y: i32, w: i32, h: i32, work: Rect) -> (i32, i32) {
    let max_x = (work.right - w).max(work.left);
    let max_y = (work.bottom - h).max(work.top);
    (x.clamp(work.left, max_x), y.clamp(work.top, max_y))
}

#[cfg(test)]
mod tests {
    use super::*;

    const FHD: Rect = Rect { left: 0, top: 0, right: 1920, bottom: 1040 };

    #[test]
    fn normal_screenshot_keeps_exact_dpi_logical_size() {
        // 150% DPI 螢幕上截到 600×300 實體像素 → 邏輯 400×200 (1:1 等大)
        let g = initial_pin_geometry(600, 300, FHD, 1.5);
        assert_eq!(g.width, 400.0);
        assert_eq!(g.height, 200.0);
        assert!((g.zoom - 1.0).abs() < 1e-6);
    }

    #[test]
    fn huge_4k_screenshot_fits_within_65_percent_of_work_area() {
        let g = initial_pin_geometry(3840, 2160, FHD, 1.0);
        assert!(g.width <= 1920.0 * 0.65 + 1.0);
        assert!(g.height <= 1040.0 * 0.65 + 1.0);
        assert!(g.zoom < 1.0);
    }

    #[test]
    fn tiny_icon_crop_respects_minimum_draggable_size() {
        let g = initial_pin_geometry(32, 32, FHD, 1.0);
        assert!(g.width >= MIN_EDGE);
        assert!(g.height >= MIN_EDGE);
    }

    #[test]
    fn cascade_placement_offsets_and_stays_inside_work_area() {
        let p0 = place_pin_initial(400.0, 300.0, FHD, 1.0, 0);
        let p1 = place_pin_initial(400.0, 300.0, FHD, 1.0, 1);
        assert_eq!(p1.0 - p0.0, 28);
        assert_eq!(p1.1 - p0.1, 28);
        assert!(p1.0 >= FHD.left && p1.0 + 400 <= FHD.right);
        assert!(p1.1 >= FHD.top && p1.1 + 300 <= FHD.bottom);
    }

    #[test]
    fn scaled_size_clamps_to_bounds_and_keeps_center() {
        let (w, h, z) = scaled_pin_size(500.0, 300.0, 10.0, FHD, 1.0);
        assert!(w <= 1920.0 * 0.92 + 1.0);
        assert!(h <= 1040.0 * 0.92 + 1.0);
        assert!(z <= MAX_ZOOM);

        let (nx, ny) = recenter_after_resize(500, 300, 400, 200, 500, 250, FHD);
        assert_eq!((nx, ny), (450, 275));

        // 貼邊放大不飛出左/上邊界
        let (cx, cy) = recenter_after_resize(0, 0, 200, 200, 400, 400, FHD);
        assert_eq!((cx, cy), (0, 0));
    }
}
