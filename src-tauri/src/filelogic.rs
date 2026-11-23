//! 「檔案」分頁的純邏輯:記錄在檔案總管複製(Ctrl+C)的檔案與資料夾(與平台無關,可單獨測試)。

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub id: u64,
    pub path: String,
    pub copied_ms: u64,
}

/// Windows 路徑不分大小寫,斜線方向也可能不同
pub fn same_path(a: &str, b: &str) -> bool {
    let norm = |s: &str| s.trim_end_matches(['\\', '/']).replace('/', "\\").to_lowercase();
    norm(a) == norm(b)
}

/// 檔名(路徑最後一段)
pub fn file_name(path: &str) -> &str {
    let p = path.trim_end_matches(['\\', '/']);
    p.rsplit(['\\', '/']).next().unwrap_or(p)
}

/// 所在資料夾(去掉最後一段)
pub fn parent_dir(path: &str) -> &str {
    let p = path.trim_end_matches(['\\', '/']);
    match p.rfind(['\\', '/']) {
        Some(i) => &p[..i],
        None => "",
    }
}

/// 一次複製的多個路徑放到最前面(保持該次複製的順序);已存在的路徑移到前面,不重複。
/// `next_id` 依序配發新 id。回傳清單是否有變化。
pub fn push_files(
    list: &mut Vec<FileEntry>,
    paths: Vec<String>,
    mut next_id: impl FnMut() -> u64,
    now_ms: u64,
    max: usize,
) -> bool {
    let mut batch: Vec<String> = Vec::new();
    for p in paths {
        if !p.trim().is_empty() && !batch.iter().any(|b| same_path(b, &p)) {
            batch.push(p);
        }
    }
    if batch.is_empty() || max == 0 {
        return false;
    }
    // 與目前最前面的一批完全相同(例如同一次複製被讀到兩次):不算變化
    if list.len() >= batch.len() && list.iter().zip(&batch).all(|(e, p)| same_path(&e.path, p)) {
        return false;
    }
    list.retain(|e| !batch.iter().any(|p| same_path(&e.path, p)));
    let fresh: Vec<FileEntry> =
        batch.into_iter().map(|path| FileEntry { id: next_id(), path, copied_ms: now_ms }).collect();
    list.splice(0..0, fresh);
    list.truncate(max);
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    fn paths(l: &[FileEntry]) -> Vec<&str> {
        l.iter().map(|e| e.path.as_str()).collect()
    }

    fn ids() -> impl FnMut() -> u64 {
        let mut n = 0;
        move || {
            n += 1;
            n
        }
    }

    #[test]
    fn batch_goes_to_front_in_order() {
        let mut l = vec![];
        let mut id = ids();
        push_files(&mut l, vec![r"C:\a\1.txt".into(), r"C:\a\2.txt".into()], &mut id, 1, 10);
        push_files(&mut l, vec![r"D:\b\3.pdf".into()], &mut id, 2, 10);
        assert_eq!(paths(&l), [r"D:\b\3.pdf", r"C:\a\1.txt", r"C:\a\2.txt"]);
    }

    #[test]
    fn duplicates_move_to_front_case_insensitive() {
        let mut l = vec![];
        let mut id = ids();
        push_files(&mut l, vec![r"C:\a\1.txt".into()], &mut id, 1, 10);
        push_files(&mut l, vec![r"D:\b\3.pdf".into()], &mut id, 2, 10);
        assert!(push_files(&mut l, vec![r"c:/A/1.TXT".into()], &mut id, 3, 10));
        assert_eq!(l.len(), 2);
        assert_eq!(l[0].path, r"c:/A/1.TXT");
    }

    #[test]
    fn same_batch_twice_is_no_change() {
        let mut l = vec![];
        let mut id = ids();
        push_files(&mut l, vec![r"C:\a\1.txt".into(), r"C:\a\2.txt".into()], &mut id, 1, 10);
        assert!(!push_files(&mut l, vec![r"C:\a\1.txt".into(), r"C:\a\2.txt".into()], &mut id, 2, 10));
        assert_eq!(l[0].id, 1);
    }

    #[test]
    fn capped_and_deduped_within_batch() {
        let mut l = vec![];
        let mut id = ids();
        let batch = vec![r"C:\x\1".into(), r"C:\x\1".into(), r"C:\x\2".into(), r"C:\x\3".into()];
        push_files(&mut l, batch, &mut id, 1, 2);
        assert_eq!(paths(&l), [r"C:\x\1", r"C:\x\2"]);
        assert!(!push_files(&mut l, vec!["  ".into()], &mut id, 2, 2));
    }

    #[test]
    fn name_and_parent() {
        assert_eq!(file_name(r"C:\a\b\報告.docx"), "報告.docx");
        assert_eq!(parent_dir(r"C:\a\b\報告.docx"), r"C:\a\b");
        assert_eq!(file_name(r"C:\a\資料夾\"), "資料夾");
        assert_eq!(parent_dir("solo"), "");
    }
}
