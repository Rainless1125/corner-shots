//! 「療癒貓咪」本機狀態、data/cat.json 儲存與 30 分鐘陪伴獎勵計時器。

use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use crate::catlogic::{self, CatRecord};
use crate::paths;

pub const EVENT_CHANGED: &str = "cat-changed";

/// 背景計時器每 30 秒檢查一次；每 5 分鐘（10 次）寫入一次磁碟，領獎時立即存檔
const TICK_INTERVAL: Duration = Duration::from_secs(30);
const SAVE_EVERY_TICKS: u32 = 10;
/// 單次 tick 最多累加 60 秒，避免系統休眠喚醒後跳秒誤算
const MAX_TICK_ELAPSED_SECS: u64 = 60;

/// 摸摸頭與逗貓的經驗值溫和冷卻（互動動畫與心情隨時可用，不受冷卻限制）
const PET_EXP_COOLDOWN: Duration = Duration::from_secs(8);
const PLAY_EXP_COOLDOWN: Duration = Duration::from_secs(12);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatView {
    pub name: String,
    pub coat: String,
    pub accessory: String,
    pub level: u32,
    pub exp: u64,
    pub exp_to_next: u64,
    pub cans: u32,
    pub mood: u8,
    pub hunger: u8,
    pub total_minutes: u64,
    pub progress_seconds: u64,
    pub next_reward_secs: u64,
    pub total_pets: u64,
    pub total_feeds: u64,
    pub total_plays: u64,
    pub adopted_at: u64,
}

impl CatView {
    fn from_record(r: &CatRecord) -> Self {
        Self {
            name: r.name.clone(),
            coat: r.coat.clone(),
            accessory: r.accessory.clone(),
            level: r.level,
            exp: r.exp,
            exp_to_next: catlogic::exp_to_next(r.level),
            cans: r.cans,
            mood: r.mood,
            hunger: r.hunger,
            total_minutes: r.total_minutes,
            progress_seconds: r.progress_seconds,
            next_reward_secs: catlogic::next_reward_secs(r),
            total_pets: r.total_pets,
            total_feeds: r.total_feeds,
            total_plays: r.total_plays,
            adopted_at: r.adopted_at,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatActionResult {
    pub cat: CatView,
    pub exp_gained: u64,
    pub leveled_up: u32,
}

struct CatInner {
    record: CatRecord,
    last_pet_exp: Option<Instant>,
    last_play_exp: Option<Instant>,
}

pub struct CatStore {
    inner: Mutex<CatInner>,
}

pub type SharedCat = Arc<CatStore>;

fn file() -> PathBuf {
    paths::data_dir().join("cat.json")
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn read_or_default() -> (CatRecord, bool) {
    let path = file();
    if let Ok(text) = fs::read_to_string(&path) {
        match serde_json::from_str::<CatRecord>(&text) {
            Ok(raw) => return (catlogic::sanitize_record(raw, now_ms()), true),
            Err(_) => {
                let _ = fs::rename(&path, path.with_extension("json.bad"));
            }
        }
    }
    let fresh = catlogic::sanitize_record(CatRecord::default(), now_ms());
    (fresh, false)
}

fn write_record(rec: &CatRecord) -> Result<(), String> {
    let path = file();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("無法建立資料夾:{e}"))?;
    }
    let json = serde_json::to_string_pretty(rec).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, json).map_err(|e| format!("無法儲存貓咪資料:{e}"))?;
    fs::rename(&tmp, &path).map_err(|e| format!("無法更新貓咪資料:{e}"))
}

impl CatStore {
    pub fn load() -> SharedCat {
        let (rec, existed) = read_or_default();
        if !existed {
            let _ = write_record(&rec);
        }
        Arc::new(Self {
            inner: Mutex::new(CatInner { record: rec, last_pet_exp: None, last_play_exp: None }),
        })
    }

    pub fn view(&self) -> CatView {
        let g = self.inner.lock().unwrap();
        CatView::from_record(&g.record)
    }

    pub(crate) fn export_record(&self) -> CatRecord {
        self.inner.lock().unwrap().record.clone()
    }

    pub(crate) fn replace_record(&self, rec: CatRecord) -> Result<(), String> {
        let clean = catlogic::sanitize_record(rec, now_ms());
        {
            let mut g = self.inner.lock().unwrap();
            g.record = clean.clone();
            g.last_pet_exp = None;
            g.last_play_exp = None;
        }
        write_record(&clean)
    }

    /// 手動編輯 data/cat.json 後重新從磁碟讀取，免重開軟體即可套用
    pub fn reload_from_disk(&self) -> Result<CatView, String> {
        let path = file();
        let text = fs::read_to_string(&path).map_err(|_| "尚未建立 data/cat.json 檔案".to_string())?;
        let raw: CatRecord = serde_json::from_str(&text).map_err(|_| "data/cat.json 格式錯誤，請檢查 JSON 語法".to_string())?;
        let clean = catlogic::sanitize_record(raw, now_ms());
        let view = {
            let mut g = self.inner.lock().unwrap();
            g.record = clean.clone();
            CatView::from_record(&g.record)
        };
        let _ = write_record(&clean);
        Ok(view)
    }

    fn tick(&self, elapsed_secs: u64, force_save: bool) -> (CatView, bool) {
        let (view, rec_to_save, rewarded) = {
            let mut g = self.inner.lock().unwrap();
            let reward = catlogic::advance_uptime(&mut g.record, elapsed_secs);
            let rewarded = reward.chunks > 0;
            let save = if rewarded || force_save { Some(g.record.clone()) } else { None };
            (CatView::from_record(&g.record), save, rewarded)
        };
        if let Some(rec) = rec_to_save {
            let _ = write_record(&rec);
        }
        (view, rewarded)
    }
}

/// 啟動背景陪伴計時器：開著軟體時每累積 30 分鐘自動送罐頭與經驗值。
pub fn spawn_ticker(app: AppHandle, cat: SharedCat) {
    thread::Builder::new()
        .name("cat-uptime".into())
        .spawn(move || {
            let mut last = Instant::now();
            let mut ticks = 0u32;
            loop {
                thread::sleep(TICK_INTERVAL);
                let now = Instant::now();
                let elapsed = now.saturating_duration_since(last).as_secs().min(MAX_TICK_ELAPSED_SECS);
                last = now;
                ticks = (ticks + 1) % SAVE_EVERY_TICKS;
                let (view, _rewarded) = cat.tick(elapsed, ticks == 0);
                let _ = app.emit(EVENT_CHANGED, view);
            }
        })
        .ok();
}

#[tauri::command]
pub fn get_cat(cat: State<'_, SharedCat>) -> CatView {
    cat.view()
}

#[tauri::command]
pub fn pet_cat(app: AppHandle, cat: State<'_, SharedCat>) -> Result<CatActionResult, String> {
    let now = Instant::now();
    let (res, rec) = {
        let mut g = cat.inner.lock().unwrap();
        let grant_exp = g.last_pet_exp.map(|t| now.saturating_duration_since(t) >= PET_EXP_COOLDOWN).unwrap_or(true);
        if grant_exp {
            g.last_pet_exp = Some(now);
        }
        let outcome = catlogic::pet_cat(&mut g.record, grant_exp);
        let view = CatView::from_record(&g.record);
        (
            CatActionResult { cat: view, exp_gained: outcome.exp_gained, leveled_up: outcome.leveled_up },
            g.record.clone(),
        )
    };
    write_record(&rec)?;
    let _ = app.emit(EVENT_CHANGED, &res.cat);
    Ok(res)
}

#[tauri::command]
pub fn play_cat(app: AppHandle, cat: State<'_, SharedCat>) -> Result<CatActionResult, String> {
    let now = Instant::now();
    let (res, rec) = {
        let mut g = cat.inner.lock().unwrap();
        let grant_exp = g.last_play_exp.map(|t| now.saturating_duration_since(t) >= PLAY_EXP_COOLDOWN).unwrap_or(true);
        if grant_exp {
            g.last_play_exp = Some(now);
        }
        let outcome = catlogic::play_cat(&mut g.record, grant_exp);
        let view = CatView::from_record(&g.record);
        (
            CatActionResult { cat: view, exp_gained: outcome.exp_gained, leveled_up: outcome.leveled_up },
            g.record.clone(),
        )
    };
    write_record(&rec)?;
    let _ = app.emit(EVENT_CHANGED, &res.cat);
    Ok(res)
}

#[tauri::command]
pub fn feed_cat(app: AppHandle, cat: State<'_, SharedCat>) -> Result<CatActionResult, String> {
    let (res, rec) = {
        let mut g = cat.inner.lock().unwrap();
        let outcome = catlogic::feed_cat(&mut g.record)?;
        let view = CatView::from_record(&g.record);
        (
            CatActionResult { cat: view, exp_gained: outcome.exp_gained, leveled_up: outcome.leveled_up },
            g.record.clone(),
        )
    };
    write_record(&rec)?;
    let _ = app.emit(EVENT_CHANGED, &res.cat);
    Ok(res)
}

#[tauri::command]
pub fn update_cat_profile(
    app: AppHandle,
    cat: State<'_, SharedCat>,
    name: Option<String>,
    coat: Option<String>,
    accessory: Option<String>,
) -> Result<CatView, String> {
    let (view, rec) = {
        let mut g = cat.inner.lock().unwrap();
        if let Some(raw_name) = name {
            g.record.name = catlogic::clean_name(&raw_name)?;
        }
        if let Some(raw_coat) = coat {
            g.record.coat = catlogic::normalize_coat(&raw_coat);
        }
        if let Some(raw_acc) = accessory {
            let lower = raw_acc.trim().to_ascii_lowercase();
            let need = catlogic::accessory_unlock_level(&lower);
            if g.record.level < need {
                return Err(format!("需要達到 Lv.{need} 才能配戴這個配件"));
            }
            g.record.accessory = catlogic::normalize_accessory(&lower, g.record.level);
        }
        (CatView::from_record(&g.record), g.record.clone())
    };
    write_record(&rec)?;
    let _ = app.emit(EVENT_CHANGED, &view);
    Ok(view)
}

#[tauri::command]
pub fn reload_cat(app: AppHandle, cat: State<'_, SharedCat>) -> Result<CatView, String> {
    let view = cat.reload_from_disk()?;
    let _ = app.emit(EVENT_CHANGED, &view);
    Ok(view)
}
