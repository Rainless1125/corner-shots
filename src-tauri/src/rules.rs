//! 與平台無關的設定驗證與登錄檔字串規則(可單獨測試)。

pub const MAX_ITEMS_LIMIT: usize = 500;
pub const EDGE_PX_LIMIT: u32 = 100;
pub const DWELL_MS_LIMIT: u64 = 5000;

pub fn validate(folder: &str, max_items: usize, edge_px: u32, dwell_ms: u64) -> Result<(), String> {
    if folder.trim().is_empty() {
        return Err("請指定截圖資料夾".into());
    }
    if max_items == 0 || max_items > MAX_ITEMS_LIMIT {
        return Err(format!("保留張數需介於 1~{MAX_ITEMS_LIMIT}"));
    }
    if edge_px == 0 || edge_px > EDGE_PX_LIMIT {
        return Err(format!("熱區大小需介於 1~{EDGE_PX_LIMIT} 像素"));
    }
    if dwell_ms > DWELL_MS_LIMIT {
        return Err(format!("停留時間不可超過 {DWELL_MS_LIMIT} 毫秒"));
    }
    Ok(())
}

pub const CLIP_MAX_LIMIT: usize = 500;

pub fn validate_clip_max(max_items: usize) -> Result<(), String> {
    if max_items == 0 || max_items > CLIP_MAX_LIMIT {
        return Err(format!("剪貼簿保留筆數需介於 1~{CLIP_MAX_LIMIT}"));
    }
    Ok(())
}

/// 開機自啟動的登錄檔值:路徑加引號,避免含空白的路徑被誤解析。
pub fn run_value(exe: &str) -> String {
    format!("\"{exe}\"")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_defaults() {
        assert!(validate("C:\\Users\\me\\Pictures\\Screenshots", 60, 5, 250).is_ok());
    }

    #[test]
    fn rejects_bad_values() {
        assert!(validate("  ", 60, 5, 250).is_err());
        assert!(validate("C:\\s", 0, 5, 250).is_err());
        assert!(validate("C:\\s", 501, 5, 250).is_err());
        assert!(validate("C:\\s", 60, 0, 250).is_err());
        assert!(validate("C:\\s", 60, 101, 250).is_err());
        assert!(validate("C:\\s", 60, 5, 5001).is_err());
        assert!(validate("C:\\s", 60, 5, 0).is_ok()); // 0 = 立即觸發
    }

    #[test]
    fn clip_max_bounds() {
        assert!(validate_clip_max(50).is_ok());
        assert!(validate_clip_max(0).is_err());
        assert!(validate_clip_max(501).is_err());
    }

    #[test]
    fn run_value_is_quoted() {
        assert_eq!(run_value("C:\\Program Files\\cs.exe"), "\"C:\\Program Files\\cs.exe\"");
    }
}
