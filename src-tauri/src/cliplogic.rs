//! 剪貼簿歷史的純邏輯(與平台無關,可單獨測試)。

use std::sync::Arc;

use serde::{Deserialize, Serialize};

/// 超過這個大小的文字不記錄,避免一次複製大量文字塞爆記憶體
pub const MAX_TEXT_BYTES: usize = 256 * 1024;
/// 釘選上限(釘選會存到磁碟)
pub const MAX_PINS: usize = 100;
/// 單張圖片最大像素數(25 MP,涵蓋雙 4K 截圖並擋下異常巨圖)
pub const MAX_IMAGE_PIXELS: u64 = 25_000_000;
/// 單張圖片壓縮為 PNG 後的上限(8 MB)
pub const MAX_IMAGE_PNG_BYTES: usize = 8 * 1024 * 1024;
/// 記憶體中最多保留幾張剪貼簿圖片
pub const MAX_IMAGE_ITEMS: usize = 15;
/// 所有剪貼簿圖片(原圖 PNG + 縮圖)合計的記憶體上限(32 MB)
pub const MAX_IMAGE_TOTAL_BYTES: usize = 32 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipEntry {
    pub id: u64,
    pub text: String,
    pub copied_ms: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ClipKind {
    Text,
    Image,
}

/// 剪貼簿圖片(只存在記憶體):以壓縮後的 PNG 保存原圖與小縮圖,大幅降低記憶體占用
#[derive(Debug, Clone, PartialEq)]
pub struct ClipImageData {
    pub width: u32,
    pub height: u32,
    pub hash: u64,
    pub png: Arc<Vec<u8>>,
    pub thumb: Arc<Vec<u8>>,
}

impl ClipImageData {
    pub fn mem_bytes(&self) -> usize {
        self.png.len().saturating_add(self.thumb.len())
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum HistoryKind {
    Text(String),
    Image(ClipImageData),
}

#[derive(Debug, Clone, PartialEq)]
pub struct HistoryEntry {
    pub id: u64,
    pub kind: HistoryKind,
    pub copied_ms: u64,
}

/// 傳給前端的剪貼簿歷史項目(支援文字與圖片)
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipView {
    pub id: u64,
    pub kind: ClipKind,
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
    pub copied_ms: u64,
}

impl HistoryEntry {
    pub fn to_view(&self) -> ClipView {
        match &self.kind {
            HistoryKind::Text(t) => ClipView {
                id: self.id,
                kind: ClipKind::Text,
                text: t.clone(),
                width: None,
                height: None,
                copied_ms: self.copied_ms,
            },
            HistoryKind::Image(img) => ClipView {
                id: self.id,
                kind: ClipKind::Image,
                text: String::new(),
                width: Some(img.width),
                height: Some(img.height),
                copied_ms: self.copied_ms,
            },
        }
    }
}

pub fn should_record(text: &str) -> bool {
    !text.trim().is_empty() && text.len() <= MAX_TEXT_BYTES
}

pub fn valid_image_dims(width: u32, height: u32) -> bool {
    width > 0 && height > 0 && (width as u64).saturating_mul(height as u64) <= MAX_IMAGE_PIXELS
}

/// 對解碼後的 RGBA 像素計算 64 位元雜湊(FNV-1a 8-byte 區塊加速),供相同圖片去重。
/// 對像素雜湊而非對 PNG 壓縮串流雜湊,確保不同程式壓出的相同圖片也能正確去重。
pub fn hash_rgba(width: u32, height: u32, rgba: &[u8]) -> u64 {
    const OFFSET: u64 = 0xcbf29ce484222325;
    const PRIME: u64 = 0x100000001b3;
    let mut h = OFFSET;
    h ^= ((width as u64) << 32) | (height as u64);
    h = h.wrapping_mul(PRIME);
    let mut chunks = rgba.chunks_exact(8);
    for c in &mut chunks {
        h ^= u64::from_le_bytes(c.try_into().unwrap());
        h = h.wrapping_mul(PRIME);
    }
    for &b in chunks.remainder() {
        h ^= b as u64;
        h = h.wrapping_mul(PRIME);
    }
    h
}

/// 加入一筆文字到最前面。相同文字只保留一筆(移到最前面),超過上限就丟掉最舊的。
/// 已釘選的文字不再進入一般歷史(點選釘選項目複製時才不會重複出現)。
/// 回傳清單是否有變化。
pub fn push(list: &mut Vec<HistoryEntry>, pins: &[ClipEntry], text: String, id: u64, now_ms: u64, max: usize) -> bool {
    if !should_record(&text) || max == 0 || pins.iter().any(|p| p.text == text) {
        return false;
    }
    if matches!(list.first().map(|e| &e.kind), Some(HistoryKind::Text(t)) if t == &text) {
        return false; // 跟最新一筆相同,不算變化
    }
    list.retain(|e| !matches!(&e.kind, HistoryKind::Text(t) if t == &text));
    list.insert(0, HistoryEntry { id, kind: HistoryKind::Text(text), copied_ms: now_ms });
    list.truncate(max);
    true
}

/// 加入一張圖片到最前面。相同雜湊只保留一筆(移到最前面),並同時套用總筆數、圖片張數與總記憶體上限。
/// 圖片超出配額時只淘汰較舊的圖片,不影響文字紀錄。回傳清單是否有變化。
pub fn push_image(list: &mut Vec<HistoryEntry>, img: ClipImageData, id: u64, now_ms: u64, max: usize) -> bool {
    push_image_with_limits(list, img, id, now_ms, max, MAX_IMAGE_ITEMS, MAX_IMAGE_TOTAL_BYTES)
}

fn push_image_with_limits(
    list: &mut Vec<HistoryEntry>,
    img: ClipImageData,
    id: u64,
    now_ms: u64,
    max: usize,
    max_images: usize,
    max_total_bytes: usize,
) -> bool {
    if max == 0
        || max_images == 0
        || !valid_image_dims(img.width, img.height)
        || img.png.is_empty()
        || img.png.len() > MAX_IMAGE_PNG_BYTES
    {
        return false;
    }
    if matches!(list.first().map(|e| &e.kind), Some(HistoryKind::Image(first)) if first.hash == img.hash) {
        return false;
    }
    list.retain(|e| !matches!(&e.kind, HistoryKind::Image(old) if old.hash == img.hash));
    list.insert(0, HistoryEntry { id, kind: HistoryKind::Image(img), copied_ms: now_ms });
    list.truncate(max);

    let mut img_count = 0usize;
    let mut img_bytes = 0usize;
    list.retain(|e| match &e.kind {
        HistoryKind::Text(_) => true,
        HistoryKind::Image(im) => {
            let size = im.mem_bytes();
            let keep = img_count < max_images && (img_count == 0 || img_bytes.saturating_add(size) <= max_total_bytes);
            if keep {
                img_count += 1;
                img_bytes = img_bytes.saturating_add(size);
            }
            keep
        }
    });
    true
}

#[derive(Debug, PartialEq)]
pub enum PinError {
    NotFound,
    Full,
}

/// 釘選:從一般歷史移到釘選清單尾端(依釘選先後固定排列,位置不會跳動)。只有文字項目可釘選。
pub fn pin(history: &mut Vec<HistoryEntry>, pins: &mut Vec<ClipEntry>, id: u64, now_ms: u64) -> Result<(), PinError> {
    let pos = history
        .iter()
        .position(|e| e.id == id && matches!(e.kind, HistoryKind::Text(_)))
        .ok_or(PinError::NotFound)?;
    let text = match &history[pos].kind {
        HistoryKind::Text(t) => t.clone(),
        HistoryKind::Image(_) => return Err(PinError::NotFound),
    };
    if pins.iter().any(|p| p.text == text) {
        history.remove(pos); // 已經釘選過同樣的文字:只移除歷史中的重複
        return Ok(());
    }
    if pins.len() >= MAX_PINS {
        return Err(PinError::Full);
    }
    let e = history.remove(pos);
    pins.push(ClipEntry { id: e.id, text, copied_ms: now_ms });
    Ok(())
}

/// 取消釘選:移回一般歷史最前面(超過上限丟掉最舊的)。
pub fn unpin(history: &mut Vec<HistoryEntry>, pins: &mut Vec<ClipEntry>, id: u64, now_ms: u64, max: usize) -> Result<(), PinError> {
    let pos = pins.iter().position(|e| e.id == id).ok_or(PinError::NotFound)?;
    let e = pins.remove(pos);
    history.retain(|h| !matches!(&h.kind, HistoryKind::Text(t) if t == &e.text));
    if max > 0 {
        history.insert(0, HistoryEntry { id: e.id, kind: HistoryKind::Text(e.text), copied_ms: now_ms });
        history.truncate(max);
    }
    Ok(())
}

#[derive(Debug, PartialEq)]
pub enum PinEditError {
    Empty,
    TooLong,
    Duplicate,
    Full,
    NotFound,
}

/// 手動新增釘選項目(加到尾端);若一般歷史中剛好有相同文字則一併移除避免重複。
pub fn add_pin(history: &mut Vec<HistoryEntry>, pins: &mut Vec<ClipEntry>, text: String, id: u64, now_ms: u64) -> Result<(), PinEditError> {
    if text.trim().is_empty() {
        return Err(PinEditError::Empty);
    }
    if text.len() > MAX_TEXT_BYTES {
        return Err(PinEditError::TooLong);
    }
    if pins.iter().any(|p| p.text == text) {
        return Err(PinEditError::Duplicate);
    }
    if pins.len() >= MAX_PINS {
        return Err(PinEditError::Full);
    }
    history.retain(|h| !matches!(&h.kind, HistoryKind::Text(t) if t == &text));
    pins.push(ClipEntry { id, text, copied_ms: now_ms });
    Ok(())
}

/// 編輯既有釘選項目(維持原排序位置)。
pub fn update_pin(history: &mut Vec<HistoryEntry>, pins: &mut Vec<ClipEntry>, id: u64, text: String, now_ms: u64) -> Result<(), PinEditError> {
    if text.trim().is_empty() {
        return Err(PinEditError::Empty);
    }
    if text.len() > MAX_TEXT_BYTES {
        return Err(PinEditError::TooLong);
    }
    let pos = pins.iter().position(|p| p.id == id).ok_or(PinEditError::NotFound)?;
    if pins.iter().any(|p| p.id != id && p.text == text) {
        return Err(PinEditError::Duplicate);
    }
    history.retain(|h| !matches!(&h.kind, HistoryKind::Text(t) if t == &text));
    pins[pos].text = text;
    pins[pos].copied_ms = now_ms;
    Ok(())
}

/// 使用者在設定中自訂的釘選個人／常用變數(存於 data/settings.json)
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PinVarsSettings {
    pub my_name: String,
    pub my_phone: String,
    pub my_email: String,
    pub my_address: String,
    pub custom_text_01: String,
    pub custom_text_02: String,
    pub custom_text_03: String,
}

impl PinVarsSettings {
    pub fn all_values(&self) -> [&str; 7] {
        [
            &self.my_name,
            &self.my_phone,
            &self.my_email,
            &self.my_address,
            &self.custom_text_01,
            &self.custom_text_02,
            &self.custom_text_03,
        ]
    }
}

/// 本機日期時間(供釘選動態變數展開使用,由平台層取得)
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LocalNow {
    pub year: u16,
    pub month: u8,
    pub day: u8,
    /// 0 = 星期日 .. 6 = 星期六
    pub weekday: u8,
    pub hour: u8,
    pub minute: u8,
    pub second: u8,
}

const WEEKDAYS: [&str; 7] = ["週日", "週一", "週二", "週三", "週四", "週五", "週六"];

const PIN_VAR_TOKENS: [&str; 12] = [
    "{{date}}",
    "{{time}}",
    "{{datetime}}",
    "{{date8}}",
    "{{weekday}}",
    "{{MyName}}",
    "{{MyPhone}}",
    "{{MyEmail}}",
    "{{MyAddress}}",
    "{{CustomText_01}}",
    "{{CustomText_02}}",
    "{{CustomText_03}}",
];

/// 檢查文字中是否包含支援的釘選動態／自訂變數
pub fn has_pin_vars(text: &str) -> bool {
    PIN_VAR_TOKENS.iter().any(|t| text.contains(t))
}

/// 單次掃描展開釘選內容中的動態與自訂變數(未定義的 `{{...}}` 原樣保留,且變數值內含 `{{...}}` 不會二次展開):
/// - 日期時間:`{{date}}`、`{{time}}`、`{{datetime}}`、`{{date8}}`、`{{weekday}}`
/// - 設定自訂:`{{MyName}}`、`{{MyPhone}}`、`{{MyEmail}}`、`{{MyAddress}}`、`{{CustomText_01}}`、`{{CustomText_02}}`、`{{CustomText_03}}`
pub fn expand_pin_vars(text: &str, now: LocalNow, vars: &PinVarsSettings) -> String {
    if !has_pin_vars(text) {
        return text.to_string();
    }
    let date = format!("{:04}-{:02}-{:02}", now.year, now.month, now.day);
    let time = format!("{:02}:{:02}", now.hour, now.minute);
    let datetime = format!("{date} {time}");
    let date8 = format!("{:04}{:02}{:02}", now.year, now.month, now.day);
    let weekday = WEEKDAYS.get((now.weekday % 7) as usize).copied().unwrap_or("");

    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find("{{") {
        out.push_str(&rest[..start]);
        let after = &rest[start + 2..];
        if let Some(end) = after.find("}}") {
            let token = &after[..end];
            let replaced: Option<&str> = match token {
                "date" => Some(&date),
                "time" => Some(&time),
                "datetime" => Some(&datetime),
                "date8" => Some(&date8),
                "weekday" => Some(weekday),
                "MyName" => Some(&vars.my_name),
                "MyPhone" => Some(&vars.my_phone),
                "MyEmail" => Some(&vars.my_email),
                "MyAddress" => Some(&vars.my_address),
                "CustomText_01" => Some(&vars.custom_text_01),
                "CustomText_02" => Some(&vars.custom_text_02),
                "CustomText_03" => Some(&vars.custom_text_03),
                _ => None,
            };
            if let Some(val) = replaced {
                out.push_str(val);
                rest = &after[end + 2..];
                continue;
            }
        }
        // 不是合法變數:原樣保留 "{{" 並往後找(避免 "{{foo {{date}}" 吃掉後面的 {{date}})
        out.push_str("{{");
        rest = after;
    }
    out.push_str(rest);
    out
}

/// 剪貼簿圖片快速儲存的預設檔名主體(不含副檔名):例如 `clip_20261213_113712`
pub fn clip_image_stem(now: LocalNow) -> String {
    format!(
        "clip_{:04}{:02}{:02}_{:02}{:02}{:02}",
        now.year, now.month, now.day, now.hour, now.minute, now.second
    )
}

/// 在指定資料夾挑出不撞檔的 `.png` 路徑(`clip_...png`、`clip_..._1.png` …)
pub fn pick_unique_png_path(
    dir: &std::path::Path,
    stem: &str,
    exists: impl Fn(&std::path::Path) -> bool,
) -> Result<std::path::PathBuf, String> {
    let first = dir.join(format!("{stem}.png"));
    if !exists(&first) {
        return Ok(first);
    }
    for n in 1..=999 {
        let candidate = dir.join(format!("{stem}_{n}.png"));
        if !exists(&candidate) {
            return Ok(candidate);
        }
    }
    Err("資料夾中已有過多同名圖片,請稍後再試".into())
}

/// 整理使用者透過另存新檔選取的圖片路徑:去空白、不可為空;若沒有 `.png` / `.jpg` / `.jpeg` 副檔名則自動補 `.png`
pub fn normalize_save_image_path(path: &str) -> Result<std::path::PathBuf, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("請指定儲存路徑".into());
    }
    let p = std::path::PathBuf::from(trimmed);
    let has_supported_ext = p
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| matches!(e.to_ascii_lowercase().as_str(), "png" | "jpg" | "jpeg"))
        .unwrap_or(false);
    if has_supported_ext {
        return Ok(p);
    }
    let mut os = p.into_os_string();
    os.push(".png");
    Ok(std::path::PathBuf::from(os))
}

/// 是否以 JPEG 格式編碼儲存(依副檔名判斷)
pub fn is_jpeg_path(path: &std::path::Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| matches!(e.to_ascii_lowercase().as_str(), "jpg" | "jpeg"))
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pin_texts(l: &[ClipEntry]) -> Vec<&str> {
        l.iter().map(|e| e.text.as_str()).collect()
    }

    fn hist_labels(l: &[HistoryEntry]) -> Vec<String> {
        l.iter()
            .map(|e| match &e.kind {
                HistoryKind::Text(t) => t.clone(),
                HistoryKind::Image(im) => format!("img:{}", im.hash),
            })
            .collect()
    }

    fn hist_text(id: u64, t: &str) -> HistoryEntry {
        HistoryEntry { id, kind: HistoryKind::Text(t.into()), copied_ms: id }
    }

    fn pin_entry(id: u64, t: &str) -> ClipEntry {
        ClipEntry { id, text: t.into(), copied_ms: id }
    }

    fn fake_img(hash: u64, png_bytes: usize) -> ClipImageData {
        ClipImageData {
            width: 100,
            height: 80,
            hash,
            png: Arc::new(vec![1u8; png_bytes]),
            thumb: Arc::new(vec![2u8; 16]),
        }
    }

    #[test]
    fn newest_first_and_capped() {
        let mut l = vec![];
        for (i, t) in ["a", "b", "c", "d"].iter().enumerate() {
            assert!(push(&mut l, &[], t.to_string(), i as u64, i as u64, 3));
        }
        assert_eq!(hist_labels(&l), ["d", "c", "b"]);
    }

    #[test]
    fn duplicate_moves_to_front() {
        let mut l = vec![];
        push(&mut l, &[], "a".into(), 1, 1, 10);
        push(&mut l, &[], "b".into(), 2, 2, 10);
        assert!(push(&mut l, &[], "a".into(), 3, 3, 10));
        assert_eq!(hist_labels(&l), ["a", "b"]);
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

    #[test]
    fn pinned_text_not_recorded_again() {
        let pins = vec![pin_entry(1, "常用地址")];
        let mut l = vec![];
        assert!(!push(&mut l, &pins, "常用地址".into(), 2, 2, 10));
        assert!(push(&mut l, &pins, "其他".into(), 3, 3, 10));
        assert_eq!(hist_labels(&l), ["其他"]);
    }

    #[test]
    fn pin_moves_to_end_of_pins_in_order() {
        let mut h = vec![hist_text(3, "c"), hist_text(2, "b"), hist_text(1, "a")];
        let mut p = vec![];
        pin(&mut h, &mut p, 2, 100).unwrap();
        pin(&mut h, &mut p, 1, 200).unwrap();
        assert_eq!(hist_labels(&h), ["c"]);
        assert_eq!(pin_texts(&p), ["b", "a"]); // 先釘的在前,位置固定
        assert_eq!(p[1].copied_ms, 200);
        assert_eq!(pin(&mut h, &mut p, 99, 0), Err(PinError::NotFound));
    }

    #[test]
    fn pin_rejects_image_entries() {
        let mut h = vec![];
        let mut p = vec![];
        assert!(push_image(&mut h, fake_img(77, 64), 10, 100, 10));
        assert_eq!(pin(&mut h, &mut p, 10, 200), Err(PinError::NotFound));
        assert_eq!(h.len(), 1);
    }

    #[test]
    fn pin_limit() {
        let mut p: Vec<ClipEntry> = (0..MAX_PINS as u64).map(|i| pin_entry(i, &format!("p{i}"))).collect();
        let mut h = vec![hist_text(1000, "new")];
        assert_eq!(pin(&mut h, &mut p, 1000, 0), Err(PinError::Full));
        assert_eq!(h.len(), 1); // 失敗時歷史不變
    }

    #[test]
    fn unpin_returns_to_front_of_history() {
        let mut h = vec![hist_text(5, "x"), hist_text(4, "y")];
        let mut p = vec![pin_entry(1, "a"), pin_entry(2, "b")];
        unpin(&mut h, &mut p, 1, 50, 2).unwrap();
        assert_eq!(pin_texts(&p), ["b"]);
        assert_eq!(hist_labels(&h), ["a", "x"]); // 回到最前面,超過上限丟掉最舊的 y
    }

    #[test]
    fn rejects_blank_and_huge() {
        let mut l = vec![];
        assert!(!push(&mut l, &[], "   \n\t".into(), 1, 1, 10));
        assert!(!push(&mut l, &[], "x".repeat(MAX_TEXT_BYTES + 1), 2, 2, 10));
        assert!(push(&mut l, &[], "x".repeat(MAX_TEXT_BYTES), 3, 3, 10));
    }

    #[test]
    fn add_pin_validates_and_dedups_history() {
        let mut h = vec![hist_text(1, "統編 12345678"), hist_text(2, "其他")];
        let mut p = vec![];
        assert_eq!(add_pin(&mut h, &mut p, "  \n ".into(), 10, 1), Err(PinEditError::Empty));
        assert_eq!(add_pin(&mut h, &mut p, "x".repeat(MAX_TEXT_BYTES + 1), 10, 1), Err(PinEditError::TooLong));
        add_pin(&mut h, &mut p, "統編 12345678".into(), 10, 100).unwrap();
        assert_eq!(pin_texts(&p), ["統編 12345678"]);
        assert_eq!(hist_labels(&h), ["其他"]); // 歷史裡的重複項目會一併移除
        assert_eq!(add_pin(&mut h, &mut p, "統編 12345678".into(), 11, 101), Err(PinEditError::Duplicate));

        let mut full: Vec<ClipEntry> = (0..MAX_PINS as u64).map(|i| pin_entry(i, &format!("p{i}"))).collect();
        assert_eq!(add_pin(&mut h, &mut full, "new".into(), 999, 200), Err(PinEditError::Full));
    }

    #[test]
    fn update_pin_keeps_position_and_checks_conflicts() {
        let mut h = vec![hist_text(1, "新地址")];
        let mut p = vec![pin_entry(10, "舊地址"), pin_entry(11, "電話")];
        assert_eq!(update_pin(&mut h, &mut p, 10, "  ".into(), 1), Err(PinEditError::Empty));
        assert_eq!(update_pin(&mut h, &mut p, 99, "abc".into(), 1), Err(PinEditError::NotFound));
        assert_eq!(update_pin(&mut h, &mut p, 10, "電話".into(), 1), Err(PinEditError::Duplicate));
        // 改成自己原本內容允許
        update_pin(&mut h, &mut p, 10, "舊地址".into(), 50).unwrap();
        // 修改為新內容,維持在第 0 個位置並清理歷史重複
        update_pin(&mut h, &mut p, 10, "新地址".into(), 60).unwrap();
        assert_eq!(pin_texts(&p), ["新地址", "電話"]);
        assert!(h.is_empty());
    }

    #[test]
    fn expand_pin_vars_replaces_supported_tokens_only() {
        let now = LocalNow { year: 2026, month: 4, day: 7, weekday: 2, hour: 9, minute: 5, second: 8 };
        let vars = PinVarsSettings {
            my_name: "王小明".into(),
            my_phone: "0912-345-678".into(),
            my_email: "ming@example.com".into(),
            my_address: "台北市信義區 1 號".into(),
            custom_text_01: "統編 12345678".into(),
            custom_text_02: "{{MyPhone}}".into(), // 不應二次展開
            custom_text_03: "".into(),
        };
        assert!(has_pin_vars("日報 {{date}}"));
        assert!(has_pin_vars("聯絡人 {{MyName}}"));
        assert!(has_pin_vars("{{CustomText_03}}"));
        assert!(!has_pin_vars("純文字 {{unknown}}"));
        assert_eq!(
            expand_pin_vars("{{date}} ({{weekday}}) {{time}} / {{datetime}} / {{date8}}_log {{unknown}}", now, &vars),
            "2026-04-07 (週二) 09:05 / 2026-04-07 09:05 / 20260407_log {{unknown}}"
        );
        assert_eq!(
            expand_pin_vars(
                "{{MyName}} / {{MyPhone}} / {{MyEmail}} / {{MyAddress}} / {{CustomText_01}} / {{CustomText_02}} / [{{CustomText_03}}]",
                now,
                &vars
            ),
            "王小明 / 0912-345-678 / ming@example.com / 台北市信義區 1 號 / 統編 12345678 / {{MyPhone}} / []"
        );
        // 前面有未閉合/不認識的 {{ 時,不應吃掉後面合法變數
        assert_eq!(expand_pin_vars("{{broken {{MyName}}~{{date}}", now, &vars), "{{broken 王小明~2026-04-07");
    }

    #[test]
    fn push_image_dedups_and_enforces_count_and_memory_budget_without_dropping_text() {
        let mut h = vec![];
        assert!(push_image_with_limits(&mut h, fake_img(1, 400), 1, 1, 20, 3, 1000));
        assert!(push(&mut h, &[], "中間文字".into(), 2, 2, 20));
        assert!(push_image_with_limits(&mut h, fake_img(2, 400), 3, 3, 20, 3, 1000));
        // 與最新相同不重複
        assert!(!push_image_with_limits(&mut h, fake_img(2, 400), 4, 4, 20, 3, 1000));
        // 舊圖片再次複製會移到最前不重複
        assert!(push_image_with_limits(&mut h, fake_img(1, 400), 5, 5, 20, 3, 1000));
        assert_eq!(hist_labels(&h), ["img:1", "img:2", "中間文字"]);

        // 再加入一張 400B 圖:總計 3 張 (416*3 > 1000) 會依記憶體上限淘汰最舊的 img:2,文字仍保留
        assert!(push_image_with_limits(&mut h, fake_img(3, 400), 6, 6, 20, 3, 1000));
        assert_eq!(hist_labels(&h), ["img:3", "img:1", "中間文字"]);

        // 圖片張數上限為 2 時,加入第 3 張只保留最新 2 張圖片與文字
        assert!(push_image_with_limits(&mut h, fake_img(4, 100), 7, 7, 20, 2, 10_000));
        assert_eq!(hist_labels(&h), ["img:4", "img:3", "中間文字"]);
    }

    #[test]
    fn hash_rgba_distinguishes_pixels_and_dimensions() {
        let a = vec![10u8; 16];
        let mut b = a.clone();
        b[15] = 11;
        assert_eq!(hash_rgba(2, 2, &a), hash_rgba(2, 2, &a));
        assert_ne!(hash_rgba(2, 2, &a), hash_rgba(2, 2, &b));
        assert_ne!(hash_rgba(2, 2, &a), hash_rgba(4, 1, &a));
    }

    #[test]
    fn clip_image_save_paths_dedup_and_normalize() {
        let now = LocalNow { year: 2026, month: 12, day: 13, weekday: 0, hour: 9, minute: 4, second: 5 };
        assert_eq!(clip_image_stem(now), "clip_20261213_090405");

        let dir = std::path::Path::new("/shots");
        let existing = std::collections::HashSet::from([
            dir.join("clip_20261213_090405.png"),
            dir.join("clip_20261213_090405_1.png"),
        ]);
        let picked = pick_unique_png_path(dir, "clip_20261213_090405", |p| existing.contains(p)).unwrap();
        assert_eq!(picked, dir.join("clip_20261213_090405_2.png"));

        assert!(normalize_save_image_path("   ").is_err());
        assert_eq!(normalize_save_image_path("/tmp/demo").unwrap(), std::path::PathBuf::from("/tmp/demo.png"));
        assert_eq!(normalize_save_image_path("/tmp/2026.12.13").unwrap(), std::path::PathBuf::from("/tmp/2026.12.13.png"));
        assert_eq!(normalize_save_image_path("/tmp/a.PNG").unwrap(), std::path::PathBuf::from("/tmp/a.PNG"));
        let jpg = normalize_save_image_path("/tmp/a.jpg").unwrap();
        assert_eq!(jpg, std::path::PathBuf::from("/tmp/a.jpg"));
        assert!(is_jpeg_path(&jpg));
        assert!(!is_jpeg_path(std::path::Path::new("/tmp/a.png")));
    }
}
