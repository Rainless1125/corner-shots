//! 剪貼簿歷史的純邏輯(與平台無關,可單獨測試)。

use serde::Serialize;

/// 超過這個大小的文字不記錄,避免一次複製大量文字塞爆記憶體
pub const MAX_TEXT_BYTES: usize = 256 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipEntry {
    pub id: u64,
    pub text: String,
    pub copied_ms: u64,
}

pub fn should_record(text: &str) -> bool {
    !text.trim().is_empty() && text.len() <= MAX_TEXT_BYTES
}

/// 加入一筆文字到最前面。相同文字只保留一筆(移到最前面),超過上限就丟掉最舊的。
/// 回傳清單是否有變化。
pub fn push(list: &mut Vec<ClipEntry>, text: String, id: u64, now_ms: u64, max: usize) -> bool {
    if !should_record(&text) || max == 0 {
        return false;
    }
    if list.first().map(|e| e.text == text).unwrap_or(false) {
        return false; // 跟最新一筆相同,不算變化
    }
    list.retain(|e| e.text != text);
    list.insert(0, ClipEntry { id, text, copied_ms: now_ms });
    list.truncate(max);
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    fn texts(l: &[ClipEntry]) -> Vec<&str> {
        l.iter().map(|e| e.text.as_str()).collect()
    }

    #[test]
    fn newest_first_and_capped() {
        let mut l = vec![];
        for (i, t) in ["a", "b", "c", "d"].iter().enumerate() {
            assert!(push(&mut l, t.to_string(), i as u64, i as u64, 3));
        }
        assert_eq!(texts(&l), ["d", "c", "b"]);
    }

    #[test]
    fn duplicate_moves_to_front() {
        let mut l = vec![];
        push(&mut l, "a".into(), 1, 1, 10);
        push(&mut l, "b".into(), 2, 2, 10);
        assert!(push(&mut l, "a".into(), 3, 3, 10));
        assert_eq!(texts(&l), ["a", "b"]);
        assert_eq!(l[0].id, 3);
    }

    #[test]
    fn same_as_latest_is_no_change() {
        let mut l = vec![];
        push(&mut l, "a".into(), 1, 1, 10);
        assert!(!push(&mut l, "a".into(), 2, 2, 10));
        assert_eq!(l.len(), 1);
        assert_eq!(l[0].id, 1);
    }

    #[test]
    fn rejects_blank_and_huge() {
        let mut l = vec![];
        assert!(!push(&mut l, "   \n\t".into(), 1, 1, 10));
        assert!(!push(&mut l, "x".repeat(MAX_TEXT_BYTES + 1), 2, 2, 10));
        assert!(push(&mut l, "x".repeat(MAX_TEXT_BYTES), 3, 3, 10));
    }
}
