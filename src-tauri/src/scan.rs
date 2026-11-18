//! 與平台、圖片函式庫無關的掃描輔助邏輯(可單獨測試)。

use std::path::Path;

const IMAGE_EXTS: &[&str] = &["png", "jpg", "jpeg", "bmp", "gif", "webp"];

pub fn is_image(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| IMAGE_EXTS.iter().any(|x| e.eq_ignore_ascii_case(x)))
        .unwrap_or(false)
}

/// FNV-1a 64 位元雜湊。跨版本穩定,用來當縮圖快取檔名。
pub fn fnv1a(data: &str) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in data.as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

/// 快取 id:路徑、修改時間、大小任一改變,id 就會改變(縮圖自動失效)。
pub fn thumb_id(path: &str, mtime_ms: u64, len: u64) -> String {
    format!("{:016x}", fnv1a(&format!("{path}|{mtime_ms}|{len}")))
}

/// 依修改時間新到舊排序,只留最近 n 筆。
pub fn pick_recent<T>(mut items: Vec<(T, u64)>, n: usize) -> Vec<(T, u64)> {
    items.sort_by(|a, b| b.1.cmp(&a.1));
    items.truncate(n);
    items
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn image_ext_case_insensitive() {
        assert!(is_image(Path::new("a/b/Screenshot 1.PNG")));
        assert!(is_image(Path::new("x.jpeg")));
        assert!(!is_image(Path::new("notes.txt")));
        assert!(!is_image(Path::new("noext")));
    }

    #[test]
    fn id_changes_with_mtime_and_size() {
        let a = thumb_id("C:/s/1.png", 100, 10);
        assert_eq!(a, thumb_id("C:/s/1.png", 100, 10));
        assert_ne!(a, thumb_id("C:/s/1.png", 101, 10));
        assert_ne!(a, thumb_id("C:/s/1.png", 100, 11));
        assert_eq!(a.len(), 16);
    }

    #[test]
    fn fnv_known_value() {
        assert_eq!(fnv1a(""), 0xcbf29ce484222325);
        assert_eq!(fnv1a("a"), 0xaf63dc4c8601ec8c);
    }

    #[test]
    fn recent_n_sorted_desc() {
        let v = vec![("a", 1), ("b", 5), ("c", 3), ("d", 9)];
        let r = pick_recent(v, 3);
        assert_eq!(r.iter().map(|x| x.0).collect::<Vec<_>>(), ["d", "b", "c"]);
    }
}
