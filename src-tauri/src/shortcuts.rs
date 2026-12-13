//! 「捷徑」分頁:使用者手動新增的資料夾、檔案或網址,點一下即開啟。存到 data/shortcuts.json。

use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};

use crate::shortlogic::{self, Shortcut, TargetKind, MAX_SHORTCUTS};
use crate::{paths, platform};

pub const EVENT_CHANGED: &str = "shortcuts-changed";

pub struct ShortcutStore {
    items: Mutex<Vec<Shortcut>>,
    next_id: AtomicU64,
}

pub type SharedShortcuts = Arc<ShortcutStore>;

/// shortcuts.json 的格式(id 每次啟動重新配發)
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct ShortcutRecord {
    pub(crate) name: String,
    pub(crate) target: String,
}

/// 給前端:附上目前的類型(網址、資料夾、檔案、找不到)
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutView {
    pub id: u64,
    pub name: String,
    pub target: String,
    /// "url" | "folder" | "file" | "missing"
    pub kind: &'static str,
}

fn file() -> PathBuf {
    paths::data_dir().join("shortcuts.json")
}

impl ShortcutStore {
    pub fn load() -> SharedShortcuts {
        let store = Arc::new(Self { items: Mutex::new(Vec::new()), next_id: AtomicU64::new(1) });
        let path = file();
        if let Ok(text) = fs::read_to_string(&path) {
            match serde_json::from_str::<Vec<ShortcutRecord>>(&text) {
                Ok(records) => {
                    let mut items = store.items.lock().unwrap();
                    for r in records.into_iter().take(MAX_SHORTCUTS) {
                        // 讀檔時也重新驗證,避免手動改壞的內容
                        if let Ok((kind, target)) = shortlogic::normalize_target(&r.target) {
                            let name = shortlogic::clean_name(&r.name, kind, &target);
                            items.push(Shortcut { id: store.next_id.fetch_add(1, Ordering::Relaxed), name, target });
                        }
                    }
                }
                Err(_) => {
                    let _ = fs::rename(&path, path.with_extension("json.bad"));
                }
            }
        }
        store
    }

    /// 先寫暫存檔再取代,避免寫到一半造成檔案損毀。
    fn save(&self) -> Result<(), String> {
        let records = self.export_records();
        let path = file();
        let tmp = path.with_extension("json.tmp");
        let text = serde_json::to_string_pretty(&records).map_err(|e| e.to_string())?;
        fs::write(&tmp, text).map_err(|e| format!("無法儲存捷徑:{e}"))?;
        fs::rename(&tmp, &path).map_err(|e| format!("無法儲存捷徑:{e}"))
    }

    /// 匯出目前全部捷徑(供備份使用)
    pub(crate) fn export_records(&self) -> Vec<ShortcutRecord> {
        self.items
            .lock()
            .unwrap()
            .iter()
            .map(|s| ShortcutRecord { name: s.name.clone(), target: s.target.clone() })
            .collect()
    }

    /// 匯入備份時整批取代捷徑清單(驗證、去重、重新配發 id 並寫入 shortcuts.json)
    pub(crate) fn replace_all(&self, records: Vec<ShortcutRecord>) -> Result<usize, String> {
        let count = {
            let mut items = self.items.lock().unwrap();
            items.clear();
            for r in records.into_iter().take(MAX_SHORTCUTS) {
                if let Ok((kind, target)) = shortlogic::normalize_target(&r.target) {
                    if !items.iter().any(|s| s.target.eq_ignore_ascii_case(&target)) {
                        let name = shortlogic::clean_name(&r.name, kind, &target);
                        items.push(Shortcut { id: self.next_id.fetch_add(1, Ordering::Relaxed), name, target });
                    }
                }
            }
            items.len()
        };
        self.save()?;
        Ok(count)
    }

    fn target_of(&self, id: u64) -> Result<String, String> {
        self.items.lock().unwrap().iter().find(|s| s.id == id).map(|s| s.target.clone()).ok_or_else(|| "找不到這個捷徑".into())
    }
}

fn kind_of(target: &str) -> &'static str {
    if matches!(shortlogic::normalize_target(target), Ok((TargetKind::Url, _))) {
        return "url";
    }
    match fs::metadata(target) {
        Ok(m) if m.is_dir() => "folder",
        Ok(_) => "file",
        Err(_) => "missing",
    }
}

fn changed(app: &AppHandle, store: &ShortcutStore) -> Result<(), String> {
    let _ = app.emit(EVENT_CHANGED, ());
    store.save()
}

#[tauri::command]
pub fn list_shortcuts(store: State<'_, SharedShortcuts>) -> Vec<ShortcutView> {
    let items = store.items.lock().unwrap().clone();
    items
        .into_iter()
        .map(|s| ShortcutView { kind: kind_of(&s.target), id: s.id, name: s.name, target: s.target })
        .collect()
}

#[tauri::command]
pub fn add_shortcut(app: AppHandle, store: State<'_, SharedShortcuts>, name: String, target: String) -> Result<(), String> {
    let (kind, target) = shortlogic::normalize_target(&target)?;
    {
        let mut items = store.items.lock().unwrap();
        if items.len() >= MAX_SHORTCUTS {
            return Err(format!("捷徑最多 {MAX_SHORTCUTS} 個"));
        }
        if items.iter().any(|s| s.target.eq_ignore_ascii_case(&target)) {
            return Err("這個路徑或網址已經在捷徑裡了".into());
        }
        let name = shortlogic::clean_name(&name, kind, &target);
        items.push(Shortcut { id: store.next_id.fetch_add(1, Ordering::Relaxed), name, target });
    }
    changed(&app, &store)
}

#[tauri::command]
pub fn update_shortcut(app: AppHandle, store: State<'_, SharedShortcuts>, id: u64, name: String, target: String) -> Result<(), String> {
    let (kind, target) = shortlogic::normalize_target(&target)?;
    {
        let mut items = store.items.lock().unwrap();
        if items.iter().any(|s| s.id != id && s.target.eq_ignore_ascii_case(&target)) {
            return Err("這個路徑或網址已經在捷徑裡了".into());
        }
        let item = items.iter_mut().find(|s| s.id == id).ok_or("找不到這個捷徑")?;
        item.name = shortlogic::clean_name(&name, kind, &target);
        item.target = target;
    }
    changed(&app, &store)
}

#[tauri::command]
pub fn remove_shortcut(app: AppHandle, store: State<'_, SharedShortcuts>, id: u64) -> Result<(), String> {
    store.items.lock().unwrap().retain(|s| s.id != id);
    changed(&app, &store)
}

fn move_shortcut(app: AppHandle, store: State<'_, SharedShortcuts>, id: u64, delta: i32) -> Result<(), String> {
    let moved = shortlogic::move_item(&mut store.items.lock().unwrap(), id, delta);
    if moved { changed(&app, &store) } else { Ok(()) }
}

/// 開啟捷徑:網址用預設瀏覽器,資料夾用檔案總管,檔案用預設程式;之後收起彈出視窗。
/// 只開啟已儲存的捷徑(依 id),前端無法要求開啟任意目標。
#[tauri::command]
pub fn open_shortcut(
    app: AppHandle,
    store: State<'_, SharedShortcuts>,
    popup: State<'_, crate::popup::SharedPopup>,
    id: u64,
) -> Result<(), String> {
    let target = store.target_of(id)?;
    if kind_of(&target) == "missing" {
        return Err("找不到這個路徑,可能已被移動、刪除,或網路磁碟尚未連線".into());
    }
    platform::shell_open(&target)?;
    crate::popup::hide(&app, popup.inner());
    Ok(())
}

/// 右鍵「開啟檔案位置」:在檔案總管中選取(只適用於資料夾與檔案)。
#[tauri::command]
pub fn reveal_shortcut(
    app: AppHandle,
    store: State<'_, SharedShortcuts>,
    popup: State<'_, crate::popup::SharedPopup>,
    id: u64,
) -> Result<(), String> {
    let target = store.target_of(id)?;
    platform::reveal_in_explorer(&target)?;
    crate::popup::hide(&app, popup.inner());
    Ok(())
}

/// 右鍵「複製路徑/網址」
#[tauri::command]
pub fn copy_shortcut_target(store: State<'_, SharedShortcuts>, id: u64) -> Result<(), String> {
    let target = store.target_of(id)?;
    crate::actions::with_clipboard(|c| c.set_text(target.clone()))
}

/// 右鍵「上移」/「下移」(前端無法傳負數以外的任意位移,固定一格)
#[tauri::command]
pub fn move_shortcut_up(app: AppHandle, store: State<'_, SharedShortcuts>, id: u64) -> Result<(), String> {
    move_shortcut(app, store, id, -1)
}

#[tauri::command]
pub fn move_shortcut_down(app: AppHandle, store: State<'_, SharedShortcuts>, id: u64) -> Result<(), String> {
    move_shortcut(app, store, id, 1)
}

/// 捷徑分頁拖曳排序後,依新的 id 順序儲存。
#[tauri::command]
pub fn reorder_shortcuts(app: AppHandle, store: State<'_, SharedShortcuts>, ids: Vec<u64>) -> Result<(), String> {
    let changed = crate::order::apply_order(&mut store.items.lock().unwrap(), &ids, |s| s.id);
    if changed { self::changed(&app, &store) } else { Ok(()) }
}
