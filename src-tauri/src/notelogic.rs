//! 「便條」的純邏輯:標題、大小限制(與平台無關,可單獨測試)。

pub const MAX_NOTES: usize = 200;
/// 單張便條的文字上限(以字元計),避免意外貼上超大內容
pub const MAX_NOTE_CHARS: usize = 20_000;
const TITLE_CHARS: usize = 40;

/// 標題:第一個非空白行(去頭尾空白),過長截斷;沒有內容時為空字串(前端顯示「空白便條」)
pub fn title_of(text: &str) -> String {
    let line = text.lines().map(str::trim).find(|l| !l.is_empty()).unwrap_or("");
    let mut t: String = line.chars().take(TITLE_CHARS).collect();
    if line.chars().count() > TITLE_CHARS {
        t.push('…');
    }
    t
}

/// 超過上限的部分截掉,並移除 NUL 等會破壞存檔的控制字元(保留換行與 Tab)
pub fn clamp_text(text: &str) -> String {
    text.chars()
        .filter(|c| !c.is_control() || *c == '\n' || *c == '\r' || *c == '\t')
        .take(MAX_NOTE_CHARS)
        .collect()
}

pub fn is_blank(text: &str) -> bool {
    text.trim().is_empty()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn titles() {
        assert_eq!(title_of("\n\n  會議重點  \n第二行"), "會議重點");
        assert_eq!(title_of("   \n \t"), "");
        let long = "很".repeat(50);
        let t = title_of(&long);
        assert_eq!(t.chars().count(), 41);
        assert!(t.ends_with('…'));
    }

    #[test]
    fn clamping() {
        assert_eq!(clamp_text("a\u{0}b\tc\nd"), "ab\tc\nd");
        assert_eq!(clamp_text(&"字".repeat(MAX_NOTE_CHARS + 10)).chars().count(), MAX_NOTE_CHARS);
        assert!(is_blank(" \n\t "));
        assert!(!is_blank(" x "));
    }
}
