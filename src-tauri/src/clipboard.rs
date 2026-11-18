//! 剪貼簿文字歷史:背景監看、只存在記憶體、點選後放回剪貼簿並自動貼上。

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::cliplogic::{self, ClipEntry};
use crate::platform;
use crate::popup::{self, SharedPopup};

pub const EVENT_CHANGED: &str = "clipboard-changed";
const POLL: Duration = Duration::from_millis(400);
/// 收起視窗後等多久再送出 Ctrl+V(滑出動畫 180ms + 餘裕)
const PASTE_DELAY: Duration = Duration::from_millis(260);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ClipboardSettings {
    pub enabled: bool,
    pub max_items: usize,
}

impl Default for ClipboardSettings {
    fn default() -> Self {
        Self { enabled: true, max_items: 50 }
    }
}

pub struct ClipHistory {
    settings: Mutex<ClipboardSettings>,
    entries: Mutex<Vec<ClipEntry>>,
    next_id: AtomicU64,
}

pub type SharedClips = Arc<ClipHistory>;

#[derive(Debug, Serialize)]
pub struct ClipList {
    pub enabled: bool,
    pub items: Vec<ClipEntry>,
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

impl ClipHistory {
    pub fn new(settings: ClipboardSettings) -> SharedClips {
        Arc::new(Self { settings: Mutex::new(settings), entries: Mutex::new(Vec::new()), next_id: AtomicU64::new(1) })
    }

    pub fn settings(&self) -> ClipboardSettings {
        self.settings.lock().unwrap().clone()
    }

    /// 套用新設定;關閉時一併清空歷史,上限變小時立即裁切。
    pub fn set_settings(&self, s: ClipboardSettings) {
        {
            let mut e = self.entries.lock().unwrap();
            if !s.enabled {
                e.clear();
            } else {
                e.truncate(s.max_items);
            }
        }
        *self.settings.lock().unwrap() = s;
    }

    fn push(&self, text: String) -> bool {
        let max = self.settings().max_items;
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        cliplogic::push(&mut self.entries.lock().unwrap(), text, id, now_ms(), max)
    }

    fn find(&self, id: u64) -> Option<String> {
        self.entries.lock().unwrap().iter().find(|e| e.id == id).map(|e| e.text.clone())
    }
}

/// 背景監看剪貼簿序號,變了才讀內容。
pub fn spawn_watcher(app: AppHandle, clips: SharedClips) {
    thread::Builder::new()
        .name("clipboard-watch".into())
        .spawn(move || {
            let mut last_seq = platform::clipboard_sequence();
            loop {
                thread::sleep(POLL);
                let seq = platform::clipboard_sequence();
                if seq == last_seq {
                    continue;
                }
                if !clips.settings().enabled {
                    last_seq = seq;
                    continue;
                }
                match platform::read_clipboard_text() {
                    // 剪貼簿正被其他程式占用:下一輪再讀
                    platform::ClipRead::Busy => continue,
                    platform::ClipRead::Skip => last_seq = seq,
                    platform::ClipRead::Text(t) => {
                        last_seq = seq;
                        if clips.push(t) {
                            let _ = app.emit(EVENT_CHANGED, ());
                        }
                    }
                }
            }
        })
        .expect("無法啟動 clipboard-watch 執行緒");
}

#[tauri::command]
pub fn list_clipboard(clips: State<'_, SharedClips>) -> ClipList {
    ClipList { enabled: clips.settings().enabled, items: clips.entries.lock().unwrap().clone() }
}

/// 把歷史中的一筆放回剪貼簿、收起視窗,並對原本的前景視窗送出 Ctrl+V。
#[tauri::command]
pub fn paste_clip(
    app: AppHandle,
    clips: State<'_, SharedClips>,
    popup: State<'_, SharedPopup>,
    id: u64,
) -> Result<(), String> {
    let text = clips.find(id).ok_or("找不到這筆內容")?;
    crate::actions::with_clipboard(|c| c.set_text(text.clone()))?;
    popup::hide(&app, popup.inner());

    let own = app.get_webview_window("main").and_then(|w| w.hwnd().ok()).map(|h| h.0 as isize);
    thread::spawn(move || {
        thread::sleep(PASTE_DELAY);
        // 視窗不搶焦點,所以前景仍是使用者原本的程式;萬一是自己(例如剛用過搜尋框)就不貼,只留在剪貼簿
        if platform::foreground_window() != own.unwrap_or(0) {
            platform::send_ctrl_v();
        }
    });
    Ok(())
}

#[tauri::command]
pub fn remove_clip(app: AppHandle, clips: State<'_, SharedClips>, id: u64) {
    clips.entries.lock().unwrap().retain(|e| e.id != id);
    let _ = app.emit(EVENT_CHANGED, ());
}

#[tauri::command]
pub fn clear_clips(app: AppHandle, clips: State<'_, SharedClips>) {
    clips.entries.lock().unwrap().clear();
    let _ = app.emit(EVENT_CHANGED, ());
}
