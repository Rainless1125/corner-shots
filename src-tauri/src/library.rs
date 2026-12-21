use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, UNIX_EPOCH};

use notify::{EventKind, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use tauri::http::{Response, StatusCode};
use tauri::{AppHandle, Emitter, Manager};

use crate::paths;
use crate::scan::{is_image, pick_recent, thumb_id};

pub const EVENT_CHANGED: &str = "screenshots-changed";
const THUMB_EDGE: u32 = 300;
const PREVIEW_EDGE: u32 = 900;
const DEBOUNCE: Duration = Duration::from_millis(300);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LibrarySettings {
    pub folder: PathBuf,
    /// 只保留最近 N 張
    pub max_items: usize,
}

impl Default for LibrarySettings {
    fn default() -> Self {
        let home = std::env::var_os("USERPROFILE")
            .or_else(|| std::env::var_os("HOME"))
            .map(PathBuf::from)
            .unwrap_or_default();
        Self { folder: home.join("Pictures").join("Screenshots"), max_items: 60 }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShotItem {
    /// 縮圖 id,前端以 thumb 協定載入
    pub id: String,
    pub path: String,
    pub name: String,
    pub modified_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ListResult {
    pub folder: String,
    pub exists: bool,
    pub items: Vec<ShotItem>,
}

/// 簡單計數信號量,限制同時解碼的大圖數量以控制 CPU 與記憶體。
struct Semaphore {
    permits: Mutex<usize>,
    cv: Condvar,
}

impl Semaphore {
    fn new(n: usize) -> Self {
        Self { permits: Mutex::new(n), cv: Condvar::new() }
    }
    fn acquire(&self) -> Permit<'_> {
        let mut p = self.permits.lock().unwrap();
        while *p == 0 {
            p = self.cv.wait(p).unwrap();
        }
        *p -= 1;
        Permit(self)
    }
}

struct Permit<'a>(&'a Semaphore);
impl Drop for Permit<'_> {
    fn drop(&mut self) {
        *self.0.permits.lock().unwrap() += 1;
        self.0.cv.notify_one();
    }
}

pub struct Library {
    settings: Mutex<LibrarySettings>,
    /// 目前清單中的 id → 原圖路徑。thumb 協定只服務這裡有的 id,避免讀取任意檔案。
    index: Mutex<HashMap<String, PathBuf>>,
    decode_slots: Semaphore,
    thumbs_dir: PathBuf,
}

pub type SharedLibrary = Arc<Library>;

impl Library {
    pub fn new(settings: LibrarySettings) -> SharedLibrary {
        let thumbs_dir = paths::data_dir().join("thumbs");
        let _ = fs::create_dir_all(&thumbs_dir);
        Arc::new(Self {
            settings: Mutex::new(settings),
            index: Mutex::new(HashMap::new()),
            decode_slots: Semaphore::new(2),
            thumbs_dir,
        })
    }

    pub fn settings(&self) -> LibrarySettings {
        self.settings.lock().unwrap().clone()
    }

    pub fn set_settings(&self, s: LibrarySettings) {
        *self.settings.lock().unwrap() = s;
    }

    pub fn list(&self) -> ListResult {
        let s = self.settings();
        let folder_str = s.folder.to_string_lossy().into_owned();
        let Ok(rd) = fs::read_dir(&s.folder) else {
            self.index.lock().unwrap().clear();
            return ListResult { folder: folder_str, exists: false, items: vec![] };
        };

        let mut files = Vec::new();
        for entry in rd.flatten() {
            let path = entry.path();
            if !is_image(&path) {
                continue;
            }
            let Ok(meta) = entry.metadata() else { continue };
            if !meta.is_file() {
                continue;
            }
            let mtime = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            files.push(((path, meta.len()), mtime));
        }

        let items: Vec<ShotItem> = pick_recent(files, s.max_items)
            .into_iter()
            .map(|((path, len), mtime)| {
                let p = path.to_string_lossy().into_owned();
                ShotItem {
                    id: thumb_id(&p, mtime, len),
                    name: path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
                    path: p,
                    modified_ms: mtime,
                }
            })
            .collect();

        {
            let mut idx = self.index.lock().unwrap();
            idx.clear();
            for it in &items {
                idx.insert(it.id.clone(), PathBuf::from(&it.path));
            }
        }
        self.prune_cache(items.iter().map(|i| i.id.clone()).collect());
        ListResult { folder: folder_str, exists: true, items }
    }

    /// 刪除不在最近 N 張內的縮圖快取。
    fn prune_cache(&self, keep: HashSet<String>) {
        let dir = self.thumbs_dir.clone();
        thread::spawn(move || {
            let Ok(rd) = fs::read_dir(&dir) else { return };
            for e in rd.flatten() {
                let p = e.path();
                let name = p.file_name().and_then(|s| s.to_str()).unwrap_or("");
                let id = name.split('.').next().unwrap_or("");
                if !keep.contains(id) {
                    let _ = fs::remove_file(&p);
                }
            }
        });
    }

    /// 以 id 取得原圖路徑。只認目前清單內的 id,前端無法指定任意路徑。
    pub fn path_for(&self, id: &str) -> Result<PathBuf, String> {
        self.index.lock().unwrap().get(id).cloned().ok_or_else(|| "找不到該截圖(清單已更新)".to_string())
    }

    /// 確保縮圖快取檔存在並回傳其路徑(拖曳預覽圖用)。
    pub fn thumb_file(&self, id: &str) -> Result<PathBuf, String> {
        self.thumbnail(id, false)?;
        Ok(self.thumbs_dir.join(format!("{id}.jpg")))
    }

    /// 取得縮圖 JPEG 位元組;快取不存在就產生。`large` 為 hover 預覽用的大尺寸版本。
    fn thumbnail(&self, id: &str, large: bool) -> Result<Vec<u8>, String> {
        let src = self.index.lock().unwrap().get(id).cloned().ok_or("unknown id")?;
        let (edge, name) = if large {
            (PREVIEW_EDGE, format!("{id}.l.jpg"))
        } else {
            (THUMB_EDGE, format!("{id}.jpg"))
        };
        let cache = self.thumbs_dir.join(&name);
        if let Ok(bytes) = fs::read(&cache) {
            return Ok(bytes);
        }
        let _permit = self.decode_slots.acquire();
        // 等待期間可能已被另一個請求產生
        if let Ok(bytes) = fs::read(&cache) {
            return Ok(bytes);
        }
        let bytes = make_thumbnail(&src, edge)?;
        let tmp = self.thumbs_dir.join(format!("{name}.tmp"));
        if fs::write(&tmp, &bytes).is_ok() {
            let _ = fs::rename(&tmp, &cache);
        }
        Ok(bytes)
    }
}

fn make_thumbnail(src: &Path, edge: u32) -> Result<Vec<u8>, String> {
    use image::codecs::jpeg::JpegEncoder;
    let img = image::open(src).map_err(|e| e.to_string())?;
    // thumbnail() 保持比例縮到框內,不放大
    let rgb = img.thumbnail(edge, edge).to_rgb8();
    let mut out = Vec::new();
    JpegEncoder::new_with_quality(&mut out, 82)
        .encode_image(&rgb)
        .map_err(|e| e.to_string())?;
    Ok(out)
}

/// thumb 協定:`thumb://localhost/<id>`(Windows 為 `http://thumb.localhost/<id>`)
/// - `<id>` / `<id>.l`:截圖縮圖 / hover 預覽大圖(JPEG)
/// - `clip-<id>` / `clip-<id>.l`:記憶體中的剪貼簿圖片縮圖 / 原圖預覽(PNG)
/// - `editor-<rev>`:圖片標註與美化視窗的原尺寸 PNG
/// - `pin-<id>`:螢幕釘選浮窗的無損 PNG
pub fn handle_thumb_request(
    app: &AppHandle,
    request: tauri::http::Request<Vec<u8>>,
    responder: tauri::UriSchemeResponder,
) {
    let raw = request.uri().path().trim_matches('/').to_string();
    if let Some(rev) = raw.strip_prefix("editor-").and_then(|s| s.parse::<u64>().ok()) {
        let ed = app.state::<crate::editor::SharedEditor>().inner().clone();
        thread::spawn(move || {
            let resp = match ed.image_bytes(rev) {
                Some(bytes) => Response::builder()
                    .header("Content-Type", "image/png")
                    .header("Cache-Control", "no-store")
                    .header("Access-Control-Allow-Origin", "*")
                    .body((*bytes).clone()),
                None => Response::builder().status(StatusCode::NOT_FOUND).body(Vec::new()),
            };
            responder.respond(resp.unwrap());
        });
        return;
    }
    if let Some(pin_id) = raw.strip_prefix("pin-").and_then(|s| s.parse::<u64>().ok()) {
        let pins = app.state::<crate::pin::SharedPins>().inner().clone();
        thread::spawn(move || {
            let resp = match pins.image_bytes(pin_id) {
                Some(bytes) => Response::builder()
                    .header("Content-Type", "image/png")
                    .header("Cache-Control", "no-store")
                    .header("Access-Control-Allow-Origin", "*")
                    .body((*bytes).clone()),
                None => Response::builder().status(StatusCode::NOT_FOUND).body(Vec::new()),
            };
            responder.respond(resp.unwrap());
        });
        return;
    }
    let (id, large) = match raw.strip_suffix(".l") {
        Some(id) => (id.to_string(), true),
        None => (raw, false),
    };
    if let Some(clip_id) = id.strip_prefix("clip-").and_then(|s| s.parse::<u64>().ok()) {
        let clips = app.state::<crate::clipboard::SharedClips>().inner().clone();
        thread::spawn(move || {
            let resp = match clips.image_bytes(clip_id, large) {
                Some(bytes) => Response::builder()
                    .header("Content-Type", "image/png")
                    .header("Cache-Control", "no-store")
                    .header("Access-Control-Allow-Origin", "*")
                    .body((*bytes).clone()),
                None => Response::builder().status(StatusCode::NOT_FOUND).body(Vec::new()),
            };
            responder.respond(resp.unwrap());
        });
        return;
    }
    let lib = app.state::<SharedLibrary>().inner().clone();
    thread::spawn(move || {
        let resp = match lib.thumbnail(&id, large) {
            Ok(bytes) => Response::builder()
                .header("Content-Type", "image/jpeg")
                .header("Cache-Control", "no-store")
                .header("Access-Control-Allow-Origin", "*")
                .body(bytes),
            Err(_) => Response::builder().status(StatusCode::NOT_FOUND).body(Vec::new()),
        };
        responder.respond(resp.unwrap());
    });
}

/// 監看截圖資料夾;資料夾變更或不存在時會自動重試。
pub fn spawn_watcher(app: AppHandle, lib: SharedLibrary) {
    thread::Builder::new()
        .name("folder-watch".into())
        .spawn(move || loop {
            let folder = lib.settings().folder;
            let (tx, rx) = std::sync::mpsc::channel();
            let mut watcher = match notify::recommended_watcher(tx) {
                Ok(w) => w,
                Err(_) => {
                    thread::sleep(Duration::from_secs(5));
                    continue;
                }
            };
            if watcher.watch(&folder, RecursiveMode::NonRecursive).is_err() {
                // 資料夾還不存在:稍後重試(例如第一次截圖才會建立)
                thread::sleep(Duration::from_secs(5));
                continue;
            }
            let _ = app.emit(EVENT_CHANGED, ());

            loop {
                match rx.recv_timeout(Duration::from_secs(1)) {
                    Ok(Ok(ev)) => {
                        if matches!(ev.kind, EventKind::Access(_) | EventKind::Other) {
                            continue;
                        }
                        // 去抖:截圖寫入會連續觸發多次事件
                        while rx.recv_timeout(DEBOUNCE).is_ok() {}
                        let _ = app.emit(EVENT_CHANGED, ());
                    }
                    Ok(Err(_)) => break, // 監看失效(資料夾被刪),重新建立
                    Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                        if lib.settings().folder != folder {
                            break; // 設定改了資料夾
                        }
                    }
                    Err(_) => break,
                }
            }
        })
        .expect("無法啟動 folder-watch 執行緒");
}

#[tauri::command]
pub fn list_screenshots(lib: tauri::State<'_, SharedLibrary>) -> ListResult {
    lib.list()
}
