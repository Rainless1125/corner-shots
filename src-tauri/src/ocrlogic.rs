//! 螢幕取字(OCR)的純邏輯:框選矩形正規化、BGRA 裁切與縮放尺寸計算、
//! 以及 Windows OCR 辨識結果的中文／英文智慧拼接(與平台無關,可單元測試)。

use crate::geometry::Rect;

/// 框選寬高皆須達到此像素才送辨識;小於此值視為不小心點一下(取消)
pub const MIN_SELECT_PX: i32 = 8;

/// 辨識前在裁切圖四周補上的靜區邊距(像素),避免貼邊文字漏辨識首尾字
pub const OCR_PAD_PX: u32 = 24;

/// 邊緣背景中位數亮度低於此值時,視為深色底淺色字(辨識前反相成白底黑字)
pub const DARK_BG_THRESHOLD: u8 = 115;

/// 依起點與終點算出正規化後的框選矩形(限制在畫面範圍內);太小時回傳 None。
pub fn selection_rect(start: (i32, i32), end: (i32, i32), bounds_w: i32, bounds_h: i32) -> Option<Rect> {
    if bounds_w <= 0 || bounds_h <= 0 {
        return None;
    }
    let left = start.0.min(end.0).clamp(0, bounds_w);
    let right = start.0.max(end.0).clamp(0, bounds_w);
    let top = start.1.min(end.1).clamp(0, bounds_h);
    let bottom = start.1.max(end.1).clamp(0, bounds_h);
    if right - left < MIN_SELECT_PX || bottom - top < MIN_SELECT_PX {
        return None;
    }
    Some(Rect { left, top, right, bottom })
}

/// 兩個選用矩形的聯集(重繪舊框與新框用)
pub fn union_opt(a: Option<Rect>, b: Option<Rect>) -> Option<Rect> {
    match (a, b) {
        (Some(x), Some(y)) => Some(x.union(y)),
        (Some(x), None) | (None, Some(x)) => Some(x),
        (None, None) => None,
    }
}

/// 計算等比例縮放到 `max_dim` 以內的目標尺寸(未超限時維持原尺寸)。
/// Windows `OcrEngine::MaxImageDimension` 約 2600px,4K 全螢幕框選需先縮小。
pub fn fit_dimensions(w: u32, h: u32, max_dim: u32) -> (u32, u32) {
    if w == 0 || h == 0 || max_dim == 0 || (w <= max_dim && h <= max_dim) {
        return (w, h);
    }
    if w >= h {
        let nh = ((h as u64 * max_dim as u64) / w as u64).max(1) as u32;
        (max_dim, nh)
    } else {
        let nw = ((w as u64 * max_dim as u64) / h as u64).max(1) as u32;
        (nw, max_dim)
    }
}

/// 計算送入 `Windows.Media.Ocr` 前的放大/縮小目標尺寸(不含四周補邊):
/// - 單行小字或小按鈕(短邊 < 48px):放大 3 倍,讓 12~16px 螢幕字接近 300 DPI 印刷字高
/// - 一般視窗/段落(短邊 < 160px 或長邊 <= 1200px):放大 2 倍
/// - 超大截圖:不放大,若超過 `max_dim - 2*pad` 則等比例縮小
pub fn preprocess_size(w: u32, h: u32, max_dim: u32, pad: u32) -> (u32, u32) {
    if w == 0 || h == 0 || max_dim == 0 {
        return (w, h);
    }
    let inner_max = max_dim.saturating_sub(pad.saturating_mul(2)).max(1);
    let min_side = w.min(h);
    let max_side = w.max(h);
    let scale: u32 = if min_side < 48 {
        3
    } else if min_side < 160 || max_side <= 1200 {
        2
    } else {
        1
    };
    fit_dimensions(w.saturating_mul(scale), h.saturating_mul(scale), inner_max)
}

/// BGRA 單像素 BT.709 亮度(0..=255)
#[inline]
fn bgra_luma(px: &[u8]) -> u8 {
    ((19u32 * px[0] as u32 + 183u32 * px[1] as u32 + 54u32 * px[2] as u32) >> 8) as u8
}

/// 取圖片四條邊界像素的中位數亮度:中位數可抵抗偶爾貼邊的字元干擾,用來判斷底色深淺與補邊顏色。
pub fn median_border_luma(bgra: &[u8], w: u32, h: u32) -> u8 {
    let (wu, hu) = (w as usize, h as usize);
    if wu == 0 || hu == 0 || bgra.len() < wu.saturating_mul(hu).saturating_mul(4) {
        return 255;
    }
    let mut samples = Vec::with_capacity(wu * 2 + hu * 2);
    for x in 0..wu {
        samples.push(bgra_luma(&bgra[x * 4..x * 4 + 4]));
        if hu > 1 {
            let off = ((hu - 1) * wu + x) * 4;
            samples.push(bgra_luma(&bgra[off..off + 4]));
        }
    }
    for y in 1..hu.saturating_sub(1) {
        let left = (y * wu) * 4;
        samples.push(bgra_luma(&bgra[left..left + 4]));
        if wu > 1 {
            let right = (y * wu + wu - 1) * 4;
            samples.push(bgra_luma(&bgra[right..right + 4]));
        }
    }
    if samples.is_empty() {
        return 255;
    }
    samples.sort_unstable();
    samples[samples.len() / 2]
}

/// 是否為深色背景(深色主題／終端機等,反相成淺底深字有助 Windows OCR 辨識)
pub fn is_dark_bg(bgra: &[u8], w: u32, h: u32) -> bool {
    median_border_luma(bgra, w, h) < DARK_BG_THRESHOLD
}

/// OCR 前處理:
/// 1. 依尺寸放大 2~3 倍(CatmullRom 保持筆畫銳利,消除小字漏認)或縮小至系統上限內
/// 2. 轉為乾淨灰階(消除 Windows ClearType 次像素彩邊),深色底時可反相為淺底深字
/// 3. 對低對比灰字進行溫和對比拉伸(不硬二值化,保留繁體中文細筆畫)
/// 4. 四周補上與背景同色的靜區邊距(24px),避免貼邊字元被截斷
pub fn prepare_bgra(bgra: &[u8], w: u32, h: u32, max_dim: u32, invert: bool) -> Option<(Vec<u8>, u32, u32)> {
    let expected = (w as usize).checked_mul(h as usize)?.checked_mul(4)?;
    if w == 0 || h == 0 || bgra.len() < expected {
        return None;
    }
    let pad = if max_dim > OCR_PAD_PX * 2 { OCR_PAD_PX } else { 0 };
    let (tw, th) = preprocess_size(w, h, max_dim, pad);

    let scaled: Vec<u8> = if (tw, th) != (w, h) {
        let img = image::RgbaImage::from_raw(w, h, bgra[..expected].to_vec())?;
        let filter = if tw > w || th > h {
            image::imageops::FilterType::CatmullRom
        } else {
            image::imageops::FilterType::Triangle
        };
        image::imageops::resize(&img, tw, th, filter).into_raw()
    } else {
        bgra[..expected].to_vec()
    };

    let raw_border = median_border_luma(&scaled, tw, th);
    let mut border_y = if invert { 255 - raw_border } else { raw_border };

    let mut luma: Vec<u8> = scaled
        .chunks_exact(4)
        .map(|px| {
            let y = bgra_luma(px);
            if invert { 255 - y } else { y }
        })
        .collect();

    // 溫和對比拉伸:僅在動態範圍偏窄(例如淡灰字)時拉開,上限 2.5 倍避免放大雜訊
    let mut hist = [0usize; 256];
    for &y in &luma {
        hist[y as usize] += 1;
    }
    let total = luma.len();
    let lo_target = total / 100;
    // 用第 95 百分位當白點:吸收 CatmullRom 放大在背景側的微小過衝,讓背景與補邊保持純白
    let hi_target = total.saturating_sub(total / 20).max(1);
    let mut acc = 0usize;
    let (mut p1, mut p95) = (0u8, 255u8);
    let mut found_lo = false;
    for (val, &count) in hist.iter().enumerate() {
        acc += count;
        if !found_lo && acc > lo_target {
            p1 = val as u8;
            found_lo = true;
        }
        if acc >= hi_target {
            p95 = val as u8;
            break;
        }
    }
    let span = p95.saturating_sub(p1);
    if (12..190).contains(&span) {
        let gain = (255.0f32 / span as f32).min(2.5);
        let map = |y: u8| -> u8 { (255.0 - (p95 as f32 - y as f32) * gain).round().clamp(0.0, 255.0) as u8 };
        for y in &mut luma {
            *y = map(*y);
        }
        border_y = map(border_y);
    }

    let fw = tw + pad * 2;
    let fh = th + pad * 2;
    let mut out = vec![0u8; (fw as usize) * (fh as usize) * 4];
    for px in out.chunks_exact_mut(4) {
        px[0] = border_y;
        px[1] = border_y;
        px[2] = border_y;
        px[3] = 255;
    }
    let (twu, thu, fwu, padu) = (tw as usize, th as usize, fw as usize, pad as usize);
    for row in 0..thu {
        let src_row = &luma[row * twu..(row + 1) * twu];
        let dst_off = ((row + padu) * fwu + padu) * 4;
        for (col, &y) in src_row.iter().enumerate() {
            let i = dst_off + col * 4;
            out[i] = y;
            out[i + 1] = y;
            out[i + 2] = y;
            out[i + 3] = 255;
        }
    }
    Some((out, fw, fh))
}

/// 從由上而下的 32 位元 BGRA 畫面緩衝裁切出指定矩形,並將每個像素的 Alpha 設為 255(完全不透明)。
pub fn crop_bgra(src: &[u8], src_w: usize, src_h: usize, rect: Rect) -> Option<(Vec<u8>, u32, u32)> {
    if rect.left < 0 || rect.top < 0 || rect.right <= rect.left || rect.bottom <= rect.top {
        return None;
    }
    let (x0, y0) = (rect.left as usize, rect.top as usize);
    let (x1, y1) = (rect.right as usize, rect.bottom as usize);
    if x1 > src_w || y1 > src_h || src.len() < src_w.checked_mul(src_h)?.checked_mul(4)? {
        return None;
    }
    let w = x1 - x0;
    let h = y1 - y0;
    let mut out = vec![0u8; w * h * 4];
    for row in 0..h {
        let s_off = ((y0 + row) * src_w + x0) * 4;
        let d_off = row * w * 4;
        out[d_off..d_off + w * 4].copy_from_slice(&src[s_off..s_off + w * 4]);
        for px in out[d_off..d_off + w * 4].chunks_exact_mut(4) {
            px[3] = 255;
        }
    }
    Some((out, w as u32, h as u32))
}

/// 判斷字元是否為中日韓文字或全形標點／符號(這些字元前後不應由 Windows OCR 硬塞空白)
pub fn is_cjk_or_fullwidth(c: char) -> bool {
    matches!(
        c as u32,
        0x3000..=0x303F // CJK 符號與標點
        | 0x3040..=0x30FF // 平假名、片假名
        | 0x3100..=0x312F // 注音符號
        | 0x3400..=0x4DBF // CJK 擴展 A
        | 0x4E00..=0x9FFF // CJK 統一表意文字
        | 0xAC00..=0xD7AF // 韓文音節
        | 0xF900..=0xFAFF // CJK 相容表意文字
        | 0xFF00..=0xFFEF // 全形 ASCII 與半形片假名
        | 0x20000..=0x2A6DF // CJK 擴展 B
    )
}

/// 將 Windows OCR 單行的多個 word 智慧拼成一行:
/// - 相鄰兩字只要其中一邊是中日韓／全形字元,直接相連(消除 Windows OCR 中文逐字加空白的問題)
/// - 兩邊都是拉丁／數字／半形符號時,保留一個空白
pub fn join_line<S: AsRef<str>>(words: &[S]) -> String {
    let mut out = String::new();
    for raw in words {
        let w = raw.as_ref().trim();
        if w.is_empty() {
            continue;
        }
        if let (Some(prev), Some(next)) = (out.chars().last(), w.chars().next()) {
            if !is_cjk_or_fullwidth(prev) && !is_cjk_or_fullwidth(next) {
                out.push(' ');
            }
        }
        out.push_str(w);
    }
    out
}

/// 將多行 OCR 辨識結果合併成最終文字(略過空白行)
pub fn join_lines(lines: &[Vec<String>]) -> String {
    lines
        .iter()
        .map(|words| join_line(words))
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn selection_normalizes_and_clamps() {
        // 由右下往左上拖曳
        let r = selection_rect((200, 150), (100, 50), 1920, 1080).unwrap();
        assert_eq!(r, Rect { left: 100, top: 50, right: 200, bottom: 150 });
        // 超出畫面邊界會裁切
        let r = selection_rect((-20, 1050), (50, 1100), 1920, 1080).unwrap();
        assert_eq!(r, Rect { left: 0, top: 1050, right: 50, bottom: 1080 });
        // 太小(不小心點一下)視為取消
        assert!(selection_rect((100, 100), (103, 102), 1920, 1080).is_none());
        assert!(selection_rect((100, 100), (200, 105), 1920, 1080).is_none());
    }

    #[test]
    fn union_opt_combines_optional_rects() {
        let a = Rect { left: 10, top: 20, right: 50, bottom: 60 };
        let b = Rect { left: 30, top: 10, right: 80, bottom: 40 };
        assert_eq!(union_opt(None, None), None);
        assert_eq!(union_opt(Some(a), None), Some(a));
        assert_eq!(union_opt(None, Some(b)), Some(b));
        assert_eq!(union_opt(Some(a), Some(b)), Some(Rect { left: 10, top: 10, right: 80, bottom: 60 }));
    }

    #[test]
    fn fit_dimensions_preserves_aspect_and_bounds() {
        assert_eq!(fit_dimensions(800, 400, 2600), (800, 400));
        assert_eq!(fit_dimensions(3840, 2160, 2600), (2600, 1462));
        assert_eq!(fit_dimensions(1000, 5200, 2600), (500, 2600));
        // 極端長寬比也不會縮成 0
        assert_eq!(fit_dimensions(10000, 1, 2600), (2600, 1));
    }

    #[test]
    fn preprocess_size_upscales_small_and_respects_max() {
        // 單行小字(短邊 < 48):放大 3 倍
        assert_eq!(preprocess_size(120, 22, 2600, 24), (360, 66));
        // 一般段落(<= 1200):放大 2 倍
        assert_eq!(preprocess_size(800, 300, 2600, 24), (1600, 600));
        // 寬長條放大時不超過 max_dim - 2*pad
        let (w, h) = preprocess_size(1800, 100, 2600, 24);
        assert_eq!(w, 2552);
        assert!(w + 48 <= 2600 && h >= 100);
        // 4K 截圖縮小並預留補邊空間
        let (w, h) = preprocess_size(3840, 2160, 2600, 24);
        assert_eq!(w, 2552);
        assert!(w + 48 <= 2600 && h + 48 <= 2600);
    }

    #[test]
    fn dark_background_detection_uses_border_median() {
        // 深色背景(30,30,30),中間有亮字
        let mut dark = vec![30u8; 10 * 10 * 4];
        for px in dark.chunks_exact_mut(4) { px[3] = 255; }
        assert!(is_dark_bg(&dark, 10, 10));
        // 淺色背景(245,245,245)
        let mut light = vec![245u8; 10 * 10 * 4];
        for px in light.chunks_exact_mut(4) { px[3] = 255; }
        assert!(!is_dark_bg(&light, 10, 10));
    }

    #[test]
    fn prepare_bgra_upscales_pads_inverts_and_stretches() {
        // 20x16 深色底(40) + 低對比淡灰字(150)
        let (w, h) = (20u32, 16u32);
        let mut src = vec![0u8; (w * h * 4) as usize];
        for y in 0..h {
            for x in 0..w {
                let is_text = (6..14).contains(&x) && (5..11).contains(&y);
                let v = if is_text { 150u8 } else { 40u8 };
                let i = ((y * w + x) * 4) as usize;
                src[i..i + 4].copy_from_slice(&[v, v, v, 255]);
            }
        }
        assert!(is_dark_bg(&src, w, h));
        let (out, fw, fh) = prepare_bgra(&src, w, h, 2600, true).unwrap();
        // 3 倍放大(60x48) + 左右上下各 24px 補邊 = 108x96
        assert_eq!((fw, fh), (60 + 48, 48 + 48));
        // 左上角補邊應已被反相並拉成淺底(接近 255)
        assert!(out[0] >= 245 && out[3] == 255);
        // 中央文字像素應被反相並拉暗(< 40)
        let ci = (((fh / 2) * fw + fw / 2) * 4) as usize;
        assert!(out[ci] < 40);
    }

    #[test]
    fn crop_bgra_extracts_rect_and_sets_opaque_alpha() {
        // 3x2 畫面,每個像素的 B,G,R,A 分別編碼座標,Alpha 刻意為 0
        let mut src = Vec::new();
        for y in 0..2u8 {
            for x in 0..3u8 {
                src.extend_from_slice(&[x, y, 99, 0]);
            }
        }
        let (out, w, h) = crop_bgra(&src, 3, 2, Rect { left: 1, top: 0, right: 3, bottom: 2 }).unwrap();
        assert_eq!((w, h), (2, 2));
        assert_eq!(
            out,
            vec![
                1, 0, 99, 255, 2, 0, 99, 255,
                1, 1, 99, 255, 2, 1, 99, 255,
            ]
        );
        // 越界回傳 None
        assert!(crop_bgra(&src, 3, 2, Rect { left: 0, top: 0, right: 4, bottom: 2 }).is_none());
    }

    #[test]
    fn join_line_handles_cjk_english_and_mixed() {
        assert_eq!(join_line(&["台", "北", "車", "站"]), "台北車站");
        assert_eq!(join_line(&["2026", "年", "12", "月", "7", "日"]), "2026年12月7日");
        assert_eq!(join_line(&["Hello", "World", "123"]), "Hello World 123");
        assert_eq!(join_line(&["價", "格", "：", "$1,200", "元"]), "價格：$1,200元");
        assert_eq!(join_line(&["錯", "誤", "代", "碼", ":", "404", "Not", "Found"]), "錯誤代碼: 404 Not Found");
    }

    #[test]
    fn join_lines_skips_empty_lines() {
        let lines = vec![
            vec!["第".into(), "一".into(), "行".into()],
            vec!["  ".into()],
            vec!["Line".into(), "2".into()],
        ];
        assert_eq!(join_lines(&lines), "第一行\nLine 2");
    }
}
