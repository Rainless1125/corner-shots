//! 螢幕取字(OCR)的純邏輯:框選矩形正規化、BGRA 裁切與縮放尺寸計算、
//! 以及 Windows OCR 辨識結果的中文／英文智慧拼接(與平台無關,可單元測試)。

use crate::geometry::Rect;

/// 框選寬高皆須達到此像素才送辨識;小於此值視為不小心點一下(取消)
pub const MIN_SELECT_PX: i32 = 8;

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
