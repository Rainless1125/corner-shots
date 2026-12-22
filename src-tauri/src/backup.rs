//! 設定與個人資料單檔 JSON 備份與還原。
//!
//! 匯出內容包含:
//! - 設定(截圖資料夾、觸發角落、關閉方式、快捷鍵、剪貼簿設定、釘選自訂變數)
//! - 釘選(pins)、捷徑(shortcuts)、便條(notes)、簡報色票庫(palettes)
//! 不包含暫存的記憶體剪貼簿歷史、縮圖快取與開機自動啟動(屬於本機登錄檔)。

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};

use crate::cat::{self, SharedCat};
use crate::catlogic::CatRecord;
use crate::clipboard::{PinRecord, SharedClips};
use crate::hot_corner::SharedConfig;
use crate::hotkey::{self, HotkeyState};
use crate::library::SharedLibrary;
use crate::notes::{NoteRecord, SharedNotes};
use crate::palettes::{PaletteRecord, SharedPalettes};
use crate::popup::{PopupSettings, SharedPopup};
use crate::rules;
use crate::settings::{self, Settings};
use crate::shortcuts::{SharedShortcuts, ShortcutRecord};

pub const BACKUP_FORMAT: &str = "corner-shots-backup";
pub const BACKUP_SCHEMA_VERSION: u32 = 1;
/// 備份檔大小上限(16 MB),避免誤選超大檔案造成記憶體暴漲
pub const MAX_BACKUP_BYTES: u64 = 16 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BackupBundle {
    pub(crate) format: String,
    pub(crate) schema_version: u32,
    #[serde(default)]
    pub(crate) app_version: String,
    #[serde(default)]
    pub(crate) exported_at: u64,
    pub(crate) settings: Settings,
    #[serde(default)]
    pub(crate) pins: Vec<PinRecord>,
    #[serde(default)]
    pub(crate) shortcuts: Vec<ShortcutRecord>,
    #[serde(default)]
    pub(crate) notes: Vec<NoteRecord>,
    #[serde(default)]
    pub(crate) palettes: Vec<PaletteRecord>,
    #[serde(default)]
    pub(crate) cat: Option<CatRecord>,
}

/// 匯出或匯入成功後回傳給前端顯示的摘要資訊
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupSummary {
    pub pins: usize,
    pub shortcuts: usize,
    pub notes: usize,
    pub palettes: usize,
    /// 匯入時若快捷鍵在本機被其他程式占用,會先停用快捷鍵並回報原因,其餘設定與資料仍正常還原
    pub hotkey_warning: Option<String>,
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// 整理匯出路徑:去空白、不可為空;若非 `.json` 結尾則自動補 `.json`
pub fn normalize_backup_path(path: &str) -> Result<PathBuf, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("請指定備份檔案路徑".into());
    }
    let p = PathBuf::from(trimmed);
    let is_json = p.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("json")).unwrap_or(false);
    if is_json {
        return Ok(p);
    }
    let mut os = p.into_os_string();
    os.push(".json");
    Ok(PathBuf::from(os))
}

/// 解析並驗證備份 JSON 內容(在套用或寫入磁碟前完成所有欄位檢查)
pub(crate) fn parse_and_validate_backup(text: &str) -> Result<BackupBundle, String> {
    let bundle: BackupBundle = serde_json::from_str(text).map_err(|_| "備份檔格式錯誤或已損毀".to_string())?;
    if bundle.format != BACKUP_FORMAT {
        return Err("這不是 corner-shots 的備份檔".into());
    }
    if bundle.schema_version == 0 {
        return Err("備份檔格式錯誤".into());
    }
    if bundle.schema_version > BACKUP_SCHEMA_VERSION {
        return Err("備份檔版本較新,請先更新 corner-shots 再匯入".into());
    }
    rules::validate(
        &bundle.settings.library.folder.to_string_lossy(),
        bundle.settings.library.max_items,
        bundle.settings.hot_corner.edge_px,
        bundle.settings.hot_corner.dwell_ms,
    )?;
    rules::validate_clip_max(bundle.settings.clipboard.max_items)?;
    rules::validate_pin_vars(&bundle.settings.pin_vars)?;
    hotkey::validate(&bundle.settings.hotkey)?;
    Ok(bundle)
}

fn write_json_atomic(dest: &Path, json: &str) -> Result<(), String> {
    let parent = dest
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .ok_or_else(|| "無效的儲存路徑".to_string())?;
    if !parent.exists() {
        return Err("指定的資料夾不存在".into());
    }
    let tmp = parent.join(format!(".corner-shots-backup-{}-{}.tmp", std::process::id(), now_ms()));
    if let Err(e) = fs::write(&tmp, json) {
        let _ = fs::remove_file(&tmp);
        return Err(format!("無法寫入備份檔:{e}"));
    }
    if let Err(e) = fs::rename(&tmp, dest) {
        let _ = fs::remove_file(&tmp);
        return Err(format!("無法儲存備份檔:{e}"));
    }
    Ok(())
}

/// 匯出目前設定、釘選、捷徑、便條與色票庫到單一 JSON 備份檔
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn export_backup(
    app: AppHandle,
    lib: State<'_, SharedLibrary>,
    cfg: State<'_, SharedConfig>,
    clips: State<'_, SharedClips>,
    popup: State<'_, SharedPopup>,
    hotkey_state: State<'_, HotkeyState>,
    shortcuts: State<'_, SharedShortcuts>,
    notes: State<'_, SharedNotes>,
    palettes: State<'_, SharedPalettes>,
    cat_store: State<'_, SharedCat>,
    path: String,
) -> Result<BackupSummary, String> {
    let dest = normalize_backup_path(&path)?;
    let bundle = BackupBundle {
        format: BACKUP_FORMAT.into(),
        schema_version: BACKUP_SCHEMA_VERSION,
        app_version: app.package_info().version.to_string(),
        exported_at: now_ms(),
        settings: Settings {
            library: lib.settings(),
            hot_corner: cfg.lock().unwrap().clone(),
            clipboard: clips.settings(),
            popup: PopupSettings { close_mode: popup.close_mode() },
            hotkey: hotkey_state.settings(),
            pin_vars: clips.pin_vars(),
        },
        pins: clips.export_pins(),
        shortcuts: shortcuts.export_records(),
        notes: notes.export_records(),
        palettes: palettes.export_records(),
        cat: Some(cat_store.export_record()),
    };
    let summary = BackupSummary {
        pins: bundle.pins.len(),
        shortcuts: bundle.shortcuts.len(),
        notes: bundle.notes.len(),
        palettes: bundle.palettes.len(),
        hotkey_warning: None,
    };
    let json = serde_json::to_string_pretty(&bundle).map_err(|e| format!("無法序列化備份:{e}"))?;
    write_json_atomic(&dest, &json)?;
    Ok(summary)
}

/// 從單一 JSON 備份檔還原設定、釘選、捷徑、便條與色票庫並立即生效
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn import_backup(
    app: AppHandle,
    lib: State<'_, SharedLibrary>,
    cfg: State<'_, SharedConfig>,
    clips: State<'_, SharedClips>,
    popup: State<'_, SharedPopup>,
    shortcuts: State<'_, SharedShortcuts>,
    notes: State<'_, SharedNotes>,
    palettes: State<'_, SharedPalettes>,
    cat_store: State<'_, SharedCat>,
    path: String,
) -> Result<BackupSummary, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("請選擇備份檔案".into());
    }
    let meta = fs::metadata(trimmed).map_err(|e| format!("無法讀取備份檔:{e}"))?;
    if meta.len() > MAX_BACKUP_BYTES {
        return Err("備份檔案過大(上限 16 MB)".into());
    }
    let text = fs::read_to_string(trimmed).map_err(|e| format!("無法讀取備份檔:{e}"))?;
    let bundle = parse_and_validate_backup(&text)?;

    // 若本機其他程式占用了備份裡的快捷鍵,先停用快捷鍵並提示使用者,不阻擋其餘設定與資料還原
    let mut next_settings = bundle.settings;
    let hotkey_warning = match hotkey::apply(&app, &next_settings.hotkey) {
        Ok(()) => None,
        Err(err) => {
            next_settings.hotkey.enabled = false;
            next_settings.hotkey.ocr_enabled = false;
            next_settings.hotkey.color_enabled = false;
            let _ = hotkey::apply(&app, &next_settings.hotkey);
            Some(err)
        }
    };

    settings::save_to_disk(&next_settings)?;
    lib.set_settings(next_settings.library.clone());
    *cfg.lock().unwrap() = next_settings.hot_corner.clone();
    clips.set_settings(next_settings.clipboard.clone());
    clips.set_pin_vars(next_settings.pin_vars.clone());
    popup.set_close_mode(next_settings.popup.close_mode);

    let pins = clips.replace_pins(bundle.pins)?;
    let shortcuts_count = shortcuts.replace_all(bundle.shortcuts)?;
    let notes_count = notes.replace_all(bundle.notes)?;
    let palettes_count = palettes.replace_all(bundle.palettes)?;
    if let Some(cat_rec) = bundle.cat {
        cat_store.replace_record(cat_rec)?;
        let _ = app.emit(cat::EVENT_CHANGED, cat_store.view());
    }

    let _ = app.emit(settings::EVENT_SETTINGS_CHANGED, ());
    let _ = app.emit(crate::clipboard::EVENT_CHANGED, ());
    let _ = app.emit(crate::shortcuts::EVENT_CHANGED, ());
    let _ = app.emit(crate::notes::EVENT_CHANGED, ());
    let _ = app.emit(crate::palettes::EVENT_CHANGED, ());
    let _ = app.emit(crate::library::EVENT_CHANGED, ());

    Ok(BackupSummary {
        pins,
        shortcuts: shortcuts_count,
        notes: notes_count,
        palettes: palettes_count,
        hotkey_warning,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::palettes::SwatchRecord;

    fn sample_bundle() -> BackupBundle {
        let mut settings = Settings::default();
        settings.library.folder = PathBuf::from("C:\\Users\\me\\Pictures\\Screenshots");
        settings.pin_vars.my_name = "王小明".into();
        BackupBundle {
            format: BACKUP_FORMAT.into(),
            schema_version: BACKUP_SCHEMA_VERSION,
            app_version: "0.14.0".into(),
            exported_at: 1_700_000_000_000,
            settings,
            pins: vec![PinRecord { text: "您好 {{MyName}}".into(), pinned_ms: 100 }],
            shortcuts: vec![ShortcutRecord { name: "GitHub".into(), target: "https://github.com".into() }],
            notes: vec![NoteRecord { text: "待辦\n買牛奶".into(), updated_ms: 200 }],
            palettes: vec![PaletteRecord {
                name: "公司品牌色".into(),
                colors: vec![SwatchRecord { hex: "#1D4ED8".into(), name: "主藍".into() }],
            }],
            cat: Some(CatRecord::default()),
        }
    }

    #[test]
    fn backup_roundtrip_and_validation() {
        let json = serde_json::to_string_pretty(&sample_bundle()).unwrap();
        let parsed = parse_and_validate_backup(&json).unwrap();
        assert_eq!(parsed.format, BACKUP_FORMAT);
        assert_eq!(parsed.settings.pin_vars.my_name, "王小明");
        assert_eq!(parsed.pins.len(), 1);
        assert_eq!(parsed.shortcuts.len(), 1);
        assert_eq!(parsed.notes.len(), 1);
        assert_eq!(parsed.palettes.len(), 1);
        assert_eq!(parsed.palettes[0].colors[0].hex, "#1D4ED8");

        // 向下相容舊版備份檔(不含 palettes 欄位)
        let mut val: serde_json::Value = serde_json::from_str(&json).unwrap();
        val.as_object_mut().unwrap().remove("palettes");
        let legacy = parse_and_validate_backup(&val.to_string()).unwrap();
        assert!(legacy.palettes.is_empty());
    }

    #[test]
    fn rejects_wrong_format_or_newer_schema() {
        assert!(parse_and_validate_backup("not json").is_err());

        let mut wrong_fmt = sample_bundle();
        wrong_fmt.format = "other-app".into();
        let err = parse_and_validate_backup(&serde_json::to_string(&wrong_fmt).unwrap()).unwrap_err();
        assert!(err.contains("corner-shots"));

        let mut newer = sample_bundle();
        newer.schema_version = BACKUP_SCHEMA_VERSION + 1;
        let err = parse_and_validate_backup(&serde_json::to_string(&newer).unwrap()).unwrap_err();
        assert!(err.contains("版本較新"));

        let mut zero = sample_bundle();
        zero.schema_version = 0;
        assert!(parse_and_validate_backup(&serde_json::to_string(&zero).unwrap()).is_err());
    }

    #[test]
    fn rejects_invalid_settings_and_hotkeys_inside_backup() {
        let mut bad_max = sample_bundle();
        bad_max.settings.library.max_items = 0;
        assert!(parse_and_validate_backup(&serde_json::to_string(&bad_max).unwrap()).is_err());

        let mut bad_hk = sample_bundle();
        bad_hk.settings.hotkey.enabled = true;
        bad_hk.settings.hotkey.keys = "Shift+KeyA".into();
        assert!(parse_and_validate_backup(&serde_json::to_string(&bad_hk).unwrap()).is_err());

        let mut dup_hk = sample_bundle();
        dup_hk.settings.hotkey.enabled = true;
        dup_hk.settings.hotkey.ocr_enabled = true;
        dup_hk.settings.hotkey.keys = "Ctrl+Alt+KeyO".into();
        dup_hk.settings.hotkey.ocr_keys = "Ctrl+Alt+KeyO".into();
        assert!(parse_and_validate_backup(&serde_json::to_string(&dup_hk).unwrap()).is_err());
    }

    #[test]
    fn normalize_backup_path_appends_json_extension() {
        assert!(normalize_backup_path("  ").is_err());
        assert_eq!(normalize_backup_path("/tmp/backup").unwrap(), PathBuf::from("/tmp/backup.json"));
        assert_eq!(normalize_backup_path("/tmp/my.backup").unwrap(), PathBuf::from("/tmp/my.backup.json"));
        assert_eq!(normalize_backup_path("/tmp/backup.json").unwrap(), PathBuf::from("/tmp/backup.json"));
        assert_eq!(normalize_backup_path("/tmp/backup.JSON").unwrap(), PathBuf::from("/tmp/backup.JSON"));
    }
}
