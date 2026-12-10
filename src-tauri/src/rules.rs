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

pub const MAX_PIN_VAR_BYTES: usize = 4096;

pub fn validate_pin_vars(vars: &crate::cliplogic::PinVarsSettings) -> Result<(), String> {
    if vars.all_values().iter().any(|v| v.len() > MAX_PIN_VAR_BYTES) {
        return Err("自訂變數單一欄位內容過長(上限 4096 位元組)".into());
    }
    Ok(())
}

/// 快捷鍵格式:「修飾鍵+…+按鍵」,例如 `Ctrl+Alt+Space`。
/// 必須包含 Ctrl、Alt 或 Win(Super) 其中之一,避免搶走一般打字(例如單獨的 A 或 Shift+A);
/// 只能有一個主要按鍵,且必須放在最後。
pub fn validate_hotkey(keys: &str) -> Result<(), String> {
    let tokens: Vec<&str> = keys.split('+').map(|t| t.trim()).collect();
    if tokens.iter().any(|t| t.is_empty()) {
        return Err("快捷鍵格式錯誤".into());
    }
    let is_mod = |t: &str| matches!(t.to_ascii_uppercase().as_str(), "CTRL" | "CONTROL" | "ALT" | "OPTION" | "SHIFT" | "SUPER" | "WIN" | "CMD" | "COMMAND");
    let (mods, keys_only): (Vec<&str>, Vec<&str>) = tokens.iter().partition(|t| is_mod(t));
    if keys_only.len() != 1 || is_mod(tokens[tokens.len() - 1]) {
        return Err("快捷鍵需要「修飾鍵 + 一個按鍵」,例如 Ctrl+Alt+Space".into());
    }
    let strong = mods.iter().any(|m| !m.eq_ignore_ascii_case("SHIFT"));
    if !strong {
        return Err("快捷鍵至少要包含 Ctrl、Alt 或 Win 其中一個".into());
    }
    Ok(())
}

/// 本專案在 GitHub 的網址前綴;檢查更新時只允許開啟這底下的網址
pub const PROJECT_URL: &str = "https://github.com/Rainless1125/corner-shots/";

/// 是否為本專案的 GitHub 網址(Release 頁面、zip 下載連結)。
/// 避免「開啟網址」的指令被拿來開任意網址或執行其他東西。
pub fn is_project_url(url: &str) -> bool {
    url.starts_with(PROJECT_URL)
        && !url.contains("..")
        && url.chars().all(|c| c.is_ascii_graphic() && c != '"' && c != '\\')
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
    fn hotkey_rules() {
        assert!(validate_hotkey("Ctrl+Alt+Space").is_ok());
        assert!(validate_hotkey("Super+Shift+KeyS").is_ok());
        assert!(validate_hotkey("Alt+F1").is_ok());
        assert!(validate_hotkey("Space").is_err()); // 沒有修飾鍵
        assert!(validate_hotkey("Shift+KeyA").is_err()); // 只有 Shift 會搶走打大寫
        assert!(validate_hotkey("Ctrl+Alt").is_err()); // 沒有主要按鍵
        assert!(validate_hotkey("Ctrl+KeyA+KeyB").is_err()); // 兩個主要按鍵
        assert!(validate_hotkey("KeyA+Ctrl").is_err()); // 主要按鍵不在最後
        assert!(validate_hotkey("Ctrl++Space").is_err());
    }

    #[test]
    fn project_url_whitelist() {
        assert!(is_project_url("https://github.com/Rainless1125/corner-shots/releases"));
        assert!(is_project_url("https://github.com/Rainless1125/corner-shots/releases/download/v0.6.0/corner-shots-v0.6.0-windows.zip"));
        assert!(!is_project_url("https://github.com/Rainless1125/corner-shots.evil.com/x"));
        assert!(!is_project_url("https://github.com/Rainless1125/corner-shots@evil.com/x"));
        assert!(!is_project_url("https://evil.com/https://github.com/Rainless1125/corner-shots/"));
        assert!(!is_project_url("https://github.com/Rainless1125/corner-shots/../../other/repo"));
        assert!(!is_project_url("https://github.com/Rainless1125/corner-shots/a b"));
        assert!(!is_project_url("https://github.com/Rainless1125/corner-shots/\"&calc"));
        assert!(!is_project_url("file:///C:/Windows/System32/calc.exe"));
    }

    #[test]
    fn run_value_is_quoted() {
        assert_eq!(run_value("C:\\Program Files\\cs.exe"), "\"C:\\Program Files\\cs.exe\"");
    }

    #[test]
    fn pin_vars_bounds() {
        let mut vars = crate::cliplogic::PinVarsSettings::default();
        assert!(validate_pin_vars(&vars).is_ok());
        vars.custom_text_01 = "a".repeat(MAX_PIN_VAR_BYTES);
        assert!(validate_pin_vars(&vars).is_ok());
        vars.custom_text_01 = "a".repeat(MAX_PIN_VAR_BYTES + 1);
        assert!(validate_pin_vars(&vars).is_err());
    }
}
