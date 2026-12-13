//! 「便條」分頁:多張文字便條,自動儲存到 data/notes.json。

use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};

use crate::notelogic::{self, MAX_NOTES};
use crate::paths;

pub const EVENT_CHANGED: &str = "notes-changed";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: u64,
    pub text: String,
    pub updated_ms: u64,
}

/// notes.json 的格式(id 每次啟動重新配發)
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct NoteRecord {
    pub(crate) text: String,
    #[serde(default)]
    pub(crate) updated_ms: u64,
}

/// 給前端的列表項目:附上標題
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteView {
    pub id: u64,
    pub title: String,
    pub text: String,
    pub updated_ms: u64,
}

pub struct NoteStore {
    items: Mutex<Vec<Note>>,
    next_id: AtomicU64,
}

pub type SharedNotes = Arc<NoteStore>;

fn file() -> PathBuf {
    paths::data_dir().join("notes.json")
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

impl NoteStore {
    pub fn load() -> SharedNotes {
        let store = Arc::new(Self { items: Mutex::new(Vec::new()), next_id: AtomicU64::new(1) });
        let path = file();
        if let Ok(text) = fs::read_to_string(&path) {
            match serde_json::from_str::<Vec<NoteRecord>>(&text) {
                Ok(records) => {
                    let mut items = store.items.lock().unwrap();
                    for r in records.into_iter().take(MAX_NOTES) {
                        items.push(Note {
                            id: store.next_id.fetch_add(1, Ordering::Relaxed),
                            text: notelogic::clamp_text(&r.text),
                            updated_ms: r.updated_ms,
                        });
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
        fs::write(&tmp, text).map_err(|e| format!("無法儲存便條:{e}"))?;
        fs::rename(&tmp, &path).map_err(|e| format!("無法儲存便條:{e}"))
    }

    /// 匯出目前全部便條(供備份使用)
    pub(crate) fn export_records(&self) -> Vec<NoteRecord> {
        self.items
            .lock()
            .unwrap()
            .iter()
            .map(|n| NoteRecord { text: n.text.clone(), updated_ms: n.updated_ms })
            .collect()
    }

    /// 匯入備份時整批取代便條清單(依長度上限裁切、重新配發 id 並寫入 notes.json)
    pub(crate) fn replace_all(&self, records: Vec<NoteRecord>) -> Result<usize, String> {
        let count = {
            let mut items = self.items.lock().unwrap();
            items.clear();
            for r in records.into_iter().take(MAX_NOTES) {
                let text = notelogic::clamp_text(&r.text);
                if notelogic::is_blank(&text) {
                    continue;
                }
                let ts = if r.updated_ms > 0 { r.updated_ms } else { now_ms() };
                items.push(Note { id: self.next_id.fetch_add(1, Ordering::Relaxed), text, updated_ms: ts });
            }
            items.len()
        };
        self.save()?;
        Ok(count)
    }
}

fn changed(app: &AppHandle, store: &NoteStore) -> Result<(), String> {
    let _ = app.emit(EVENT_CHANGED, ());
    store.save()
}

#[tauri::command]
pub fn list_notes(store: State<'_, SharedNotes>) -> Vec<NoteView> {
    let items = store.items.lock().unwrap().clone();
    items
        .into_iter()
        .map(|n| NoteView { title: notelogic::title_of(&n.text), id: n.id, text: n.text, updated_ms: n.updated_ms })
        .collect()
}

/// 新增一張空白便條(放在最上面),回傳它的 id。
#[tauri::command]
pub fn create_note(app: AppHandle, store: State<'_, SharedNotes>) -> Result<u64, String> {
    let id = {
        let mut items = store.items.lock().unwrap();
        if items.len() >= MAX_NOTES {
            return Err(format!("便條最多 {MAX_NOTES} 張"));
        }
        let id = store.next_id.fetch_add(1, Ordering::Relaxed);
        items.insert(0, Note { id, text: String::new(), updated_ms: now_ms() });
        id
    };
    changed(&app, &store)?;
    Ok(id)
}

/// 編輯時自動儲存。內容沒變就不寫檔。
#[tauri::command]
pub fn update_note(app: AppHandle, store: State<'_, SharedNotes>, id: u64, text: String) -> Result<(), String> {
    let text = notelogic::clamp_text(&text);
    {
        let mut items = store.items.lock().unwrap();
        let note = items.iter_mut().find(|n| n.id == id).ok_or("找不到這張便條")?;
        if note.text == text {
            return Ok(());
        }
        note.text = text;
        note.updated_ms = now_ms();
    }
    changed(&app, &store)
}

#[tauri::command]
pub fn delete_note(app: AppHandle, store: State<'_, SharedNotes>, id: u64) -> Result<(), String> {
    store.items.lock().unwrap().retain(|n| n.id != id);
    changed(&app, &store)
}

/// 離開編輯畫面時:沒有寫任何內容的便條自動刪除。
#[tauri::command]
pub fn discard_note_if_blank(app: AppHandle, store: State<'_, SharedNotes>, id: u64) -> Result<(), String> {
    let removed = {
        let mut items = store.items.lock().unwrap();
        let before = items.len();
        items.retain(|n| !(n.id == id && notelogic::is_blank(&n.text)));
        items.len() != before
    };
    if removed { changed(&app, &store) } else { Ok(()) }
}

#[tauri::command]
pub fn reorder_notes(app: AppHandle, store: State<'_, SharedNotes>, ids: Vec<u64>) -> Result<(), String> {
    let moved = crate::order::apply_order(&mut store.items.lock().unwrap(), &ids, |n| n.id);
    if moved { changed(&app, &store) } else { Ok(()) }
}

#[tauri::command]
pub fn copy_note(store: State<'_, SharedNotes>, id: u64) -> Result<(), String> {
    let text = store.items.lock().unwrap().iter().find(|n| n.id == id).map(|n| n.text.clone()).ok_or("找不到這張便條")?;
    crate::actions::with_clipboard(|c| c.set_text(text.clone()))
}
