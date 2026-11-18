//! 輕量診斷紀錄:寫到 exe 旁的 data/debug.log,超過 256KB 會輪替成 debug.old.log。
//! 只記錄視窗狀態等少量資訊,不含檔案內容或個人資料。

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::paths;

const MAX_BYTES: u64 = 256 * 1024;
static SEQ: AtomicU64 = AtomicU64::new(0);

pub fn log(msg: &str) {
    let dir = paths::data_dir();
    let path = dir.join("debug.log");
    if fs::metadata(&path).map(|m| m.len() > MAX_BYTES).unwrap_or(false) {
        let _ = fs::rename(&path, dir.join("debug.old.log"));
    }
    let n = SEQ.fetch_add(1, Ordering::Relaxed) + 1;
    let ms = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(&path) {
        let _ = writeln!(f, "#{n} {ms} {msg}");
    }
}
