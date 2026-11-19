//! 剪貼簿歷史的純邏輯(與平台無關,可單獨測試)。

use serde::Serialize;

/// 超過這個大小的文字不記錄,避免一次複製大量文字塞爆記憶體
pub const MAX_TEXT_BYTES: usize = 256 * 1024;
/// 釘選上限(釘選會存到磁碟)
pub const MAX_PINS: usize = 100;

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
/// 已釘選的文字不再進入一般歷史(點選釘選項目複製時才不會重複出現)。
/// 回傳清單是否有變化。
pub fn push(list: &mut Vec<ClipEntry>, pins: &[ClipEntry], text: String, id: u64, now_ms: u64, max: usize) -> bool {
    if !should_record(&text) || max == 0 || pins.iter().any(|p| p.text == text) {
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

#[derive(Debug, PartialEq)]
pub enum PinError {
    NotFound,
    Full,
}

/// 釘選:從一般歷史移到釘選清單尾端(依釘選先後固定排列,位置不會跳動)。
pub fn pin(history: &mut Vec<ClipEntry>, pins: &mut Vec<ClipEntry>, id: u64, now_ms: u64) -> Result<(), PinError> {
    let pos = history.iter().position(|e| e.id == id).ok_or(PinError::NotFound)?;
    if pins.iter().any(|p| p.text == history[pos].text) {
        history.remove(pos); // 已經釘選過同樣的文字:只移除歷史中的重複
        return Ok(());
    }
    if pins.len() >= MAX_PINS {
        return Err(PinError::Full);
    }
    let mut e = history.remove(pos);
    e.copied_ms = now_ms;
    pins.push(e);
    Ok(())
}

/// 取消釘選:移回一般歷史最前面(超過上限丟掉最舊的)。
pub fn unpin(history: &mut Vec<ClipEntry>, pins: &mut Vec<ClipEntry>, id: u64, now_ms: u64, max: usize) -> Result<(), PinError> {
    let pos = pins.iter().position(|e| e.id == id).ok_or(PinError::NotFound)?;
    let mut e = pins.remove(pos);
    history.retain(|h| h.text != e.text);
    if max > 0 {
        e.copied_ms = now_ms;
        history.insert(0, e);
        history.truncate(max);
    }
    Ok(())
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
            assert!(push(&mut l, &[], t.to_string(), i as u64, i as u64, 3));
        }
        assert_eq!(texts(&l), ["d", "c", "b"]);
    }

    #[test]
    fn duplicate_moves_to_front() {
        let mut l = vec![];
        push(&mut l, &[], "a".into(), 1, 1, 10);
        push(&mut l, &[], "b".into(), 2, 2, 10);
        assert!(push(&mut l, &[], "a".into(), 3, 3, 10));
        assert_eq!(texts(&l), ["a", "b"]);
        assert_eq!(l[0].id, 3);
    }

    #[test]
    fn same_as_latest_is_no_change() {
        let mut l = vec![];
        push(&mut l, &[], "a".into(), 1, 1, 10);
        assert!(!push(&mut l, &[], "a".into(), 2, 2, 10));
        assert_eq!(l.len(), 1);
        assert_eq!(l[0].id, 1);
    }

    fn entry(id: u64, t: &str) -> ClipEntry {
        ClipEntry { id, text: t.into(), copied_ms: id }
    }

    #[test]
    fn pinned_text_not_recorded_again() {
        let pins = vec![entry(1, "常用地址")];
        let mut l = vec![];
        assert!(!push(&mut l, &pins, "常用地址".into(), 2, 2, 10));
        assert!(push(&mut l, &pins, "其他".into(), 3, 3, 10));
        assert_eq!(texts(&l), ["其他"]);
    }

    #[test]
    fn pin_moves_to_end_of_pins_in_order() {
        let mut h = vec![entry(3, "c"), entry(2, "b"), entry(1, "a")];
        let mut p = vec![];
        pin(&mut h, &mut p, 2, 100).unwrap();
        pin(&mut h, &mut p, 1, 200).unwrap();
        assert_eq!(texts(&h), ["c"]);
        assert_eq!(texts(&p), ["b", "a"]); // 先釘的在前,位置固定
        assert_eq!(p[1].copied_ms, 200);
        assert_eq!(pin(&mut h, &mut p, 99, 0), Err(PinError::NotFound));
    }

    #[test]
    fn pin_limit() {
        let mut p: Vec<ClipEntry> = (0..MAX_PINS as u64).map(|i| entry(i, &format!("p{i}"))).collect();
        let mut h = vec![entry(1000, "new")];
        assert_eq!(pin(&mut h, &mut p, 1000, 0), Err(PinError::Full));
        assert_eq!(h.len(), 1); // 失敗時歷史不變
    }

    #[test]
    fn unpin_returns_to_front_of_history() {
        let mut h = vec![entry(5, "x"), entry(4, "y")];
        let mut p = vec![entry(1, "a"), entry(2, "b")];
        unpin(&mut h, &mut p, 1, 50, 2).unwrap();
        assert_eq!(texts(&p), ["b"]);
        assert_eq!(texts(&h), ["a", "x"]); // 回到最前面,超過上限丟掉最舊的 y
    }

    #[test]
    fn rejects_blank_and_huge() {
        let mut l = vec![];
        assert!(!push(&mut l, &[], "   \n\t".into(), 1, 1, 10));
        assert!(!push(&mut l, &[], "x".repeat(MAX_TEXT_BYTES + 1), 2, 2, 10));
        assert!(push(&mut l, &[], "x".repeat(MAX_TEXT_BYTES), 3, 3, 10));
    }
}
