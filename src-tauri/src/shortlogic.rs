//! 「捷徑」分頁的純邏輯:整理使用者輸入的路徑或網址、預設名稱、排序(與平台無關,可單獨測試)。

use serde::{Deserialize, Serialize};

pub const MAX_SHORTCUTS: usize = 200;
const MAX_NAME_CHARS: usize = 80;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Shortcut {
    pub id: u64,
    pub name: String,
    pub target: String,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum TargetKind {
    Url,
    Path,
}

/// 整理輸入:去掉前後空白與檔案總管「複製路徑」帶的引號;`www.` 開頭補上 https://。
/// 只接受 http/https 網址,或絕對路徑(C:\… 或 \\server\share\…)。
pub fn normalize_target(input: &str) -> Result<(TargetKind, String), String> {
    let mut s = input.trim();
    if s.len() >= 2 && s.starts_with('"') && s.ends_with('"') {
        s = s[1..s.len() - 1].trim();
    }
    if s.is_empty() {
        return Err("請輸入資料夾路徑或網址".into());
    }
    if s.chars().any(|c| c.is_control()) {
        return Err("路徑或網址包含無效的字元".into());
    }
    let lower = s.to_ascii_lowercase();
    if lower.starts_with("http://") || lower.starts_with("https://") || lower.starts_with("www.") {
        if s.contains(char::is_whitespace) || s.contains('"') {
            return Err("網址不能包含空白或引號".into());
        }
        let url = if lower.starts_with("www.") { format!("https://{s}") } else { s.to_string() };
        let host_part = url.splitn(2, "://").nth(1).unwrap_or("");
        if host_part.is_empty() || host_part.starts_with('/') {
            return Err("網址格式不正確".into());
        }
        return Ok((TargetKind::Url, url));
    }
    if s.contains("://") {
        return Err("只支援 http:// 或 https:// 開頭的網址".into());
    }
    let bytes = s.as_bytes();
    let drive = bytes.len() >= 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && (bytes[2] == b'\\' || bytes[2] == b'/');
    let drive_root = bytes.len() == 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':';
    let unc = s.starts_with("\\\\") && s.len() > 2;
    if !(drive || drive_root || unc) {
        return Err("請輸入完整路徑(例如 C:\\資料夾 或 \\\\伺服器\\共用),或 http/https 網址".into());
    }
    let path = if drive_root { format!("{s}\\") } else { s.to_string() };
    Ok((TargetKind::Path, path))
}

/// 沒有填名稱時的預設名稱:網址取網域(去掉 www.),路徑取最後一段(磁碟根目錄則為「C:」)。
pub fn default_name(kind: TargetKind, target: &str) -> String {
    match kind {
        TargetKind::Url => {
            let rest = target.splitn(2, "://").nth(1).unwrap_or(target);
            let host = rest.split(['/', '?', '#']).next().unwrap_or(rest);
            let host = host.rsplit('@').next().unwrap_or(host);
            host.strip_prefix("www.").unwrap_or(host).to_string()
        }
        TargetKind::Path => {
            let p = target.trim_end_matches(['\\', '/']);
            let last = p.rsplit(['\\', '/']).next().unwrap_or(p);
            if last.is_empty() { target.to_string() } else { last.to_string() }
        }
    }
}

/// 整理名稱:去頭尾空白、限制長度;空白則用預設名稱。
pub fn clean_name(name: &str, kind: TargetKind, target: &str) -> String {
    let n: String = name.trim().chars().filter(|c| !c.is_control()).take(MAX_NAME_CHARS).collect();
    if n.is_empty() { default_name(kind, target) } else { n }
}

/// 上移(delta < 0)或下移(delta > 0);到頂或到底就不動。回傳是否有移動。
pub fn move_item(list: &mut [Shortcut], id: u64, delta: i32) -> bool {
    let Some(i) = list.iter().position(|s| s.id == id) else { return false };
    let j = i as i64 + delta as i64;
    if j < 0 || j >= list.len() as i64 || delta == 0 {
        return false;
    }
    let j = j as usize;
    let item = list[i].clone();
    if j < i {
        list[j..=i].rotate_right(1);
    } else {
        list[i..=j].rotate_left(1);
    }
    list[j] = item;
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ok(s: &str) -> (TargetKind, String) {
        normalize_target(s).unwrap()
    }

    #[test]
    fn urls() {
        assert_eq!(ok("https://github.com/x"), (TargetKind::Url, "https://github.com/x".into()));
        assert_eq!(ok("  HTTP://Example.com  "), (TargetKind::Url, "HTTP://Example.com".into()));
        assert_eq!(ok("www.google.com"), (TargetKind::Url, "https://www.google.com".into()));
        assert!(normalize_target("https://a b.com").is_err());
        assert!(normalize_target("https://").is_err());
        assert!(normalize_target("ftp://x.com").is_err());
        assert!(normalize_target("javascript://alert(1)").is_err());
        assert!(normalize_target("file:///C:/x").is_err());
    }

    #[test]
    fn paths() {
        assert_eq!(ok(r#""C:\Users\me\Documents\報告""#), (TargetKind::Path, r"C:\Users\me\Documents\報告".into()));
        assert_eq!(ok(r"\\nas\share\專案"), (TargetKind::Path, r"\\nas\share\專案".into()));
        assert_eq!(ok("D:"), (TargetKind::Path, r"D:\".into()));
        assert_eq!(ok("d:/data"), (TargetKind::Path, "d:/data".into()));
        assert!(normalize_target(r"Documents\報告").is_err()); // 相對路徑
        assert!(normalize_target("   ").is_err());
        assert!(normalize_target("C:\\a\u{0}b").is_err());
    }

    #[test]
    fn names() {
        assert_eq!(default_name(TargetKind::Url, "https://www.google.com/search?q=1"), "google.com");
        assert_eq!(default_name(TargetKind::Url, "https://user@intra.corp.local:8080/x"), "intra.corp.local:8080");
        assert_eq!(default_name(TargetKind::Path, r"C:\Users\me\專案資料\"), "專案資料");
        assert_eq!(default_name(TargetKind::Path, r"D:\"), r"D:");
        assert_eq!(clean_name("  ", TargetKind::Path, r"C:\x\y"), "y");
        assert_eq!(clean_name(" 週報 ", TargetKind::Path, r"C:\x\y"), "週報");
        assert_eq!(clean_name(&"名".repeat(100), TargetKind::Path, r"C:\x").chars().count(), 80);
    }

    #[test]
    fn moving() {
        let mut l: Vec<Shortcut> = (1..=4).map(|i| Shortcut { id: i, name: i.to_string(), target: String::new() }).collect();
        let ids = |l: &[Shortcut]| l.iter().map(|s| s.id).collect::<Vec<_>>();
        assert!(move_item(&mut l, 3, -1));
        assert_eq!(ids(&l), [1, 3, 2, 4]);
        assert!(move_item(&mut l, 1, 1));
        assert_eq!(ids(&l), [3, 1, 2, 4]);
        assert!(!move_item(&mut l, 3, -1)); // 已在最上面
        assert!(!move_item(&mut l, 4, 1)); // 已在最下面
        assert!(!move_item(&mut l, 99, 1));
    }
}
