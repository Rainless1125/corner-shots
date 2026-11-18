use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::geometry::{in_corner, Corner, Rect};
use crate::platform::cursor_info;
use crate::popup::{self, SharedPopup};
use crate::trigger::DwellTrigger;

pub const EVENT_TRIGGERED: &str = "hot-corner-triggered";
const POLL_INTERVAL: Duration = Duration::from_millis(60);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HotCornerConfig {
    pub corner: Corner,
    /// 熱區邊長(邏輯像素,會依螢幕縮放換算成實體像素)
    pub edge_px: u32,
    /// 需連續停留的毫秒數
    pub dwell_ms: u64,
}

impl Default for HotCornerConfig {
    fn default() -> Self {
        Self { corner: Corner::BottomRight, edge_px: 5, dwell_ms: 250 }
    }
}

pub type SharedConfig = Arc<Mutex<HotCornerConfig>>;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TriggerPayload {
    pub corner: Corner,
    pub monitor: Rect,
    pub work_area: Rect,
    pub scale: f64,
    pub cursor: (i32, i32),
}

/// 啟動背景輪詢執行緒。
pub fn spawn(app: AppHandle, config: SharedConfig, popup: SharedPopup) {
    thread::Builder::new()
        .name("hot-corner".into())
        .spawn(move || {
            let mut trigger = DwellTrigger::new(Duration::from_millis(config.lock().unwrap().dwell_ms));
            loop {
                thread::sleep(POLL_INTERVAL);
                let cfg = config.lock().unwrap().clone();
                trigger.set_dwell(Duration::from_millis(cfg.dwell_ms));

                let Some(info) = cursor_info() else {
                    trigger.update(false, Instant::now());
                    continue;
                };
                // 熱區邊長依螢幕縮放換算,至少 1 實體像素
                let edge = ((cfg.edge_px as f64 * info.scale).round() as i32).max(1);
                let inside = in_corner(info.x, info.y, info.monitor, cfg.corner, edge);

                if trigger.update(inside, Instant::now()) {
                    let payload = TriggerPayload {
                        corner: cfg.corner,
                            monitor: info.monitor,
                            work_area: info.work_area,
                            scale: info.scale,
                            cursor: (info.x, info.y),
                        };
                    let _ = app.emit(EVENT_TRIGGERED, payload.clone());
                    popup::show(&app, &popup, &payload);
                }
            }
        })
        .expect("無法啟動 hot-corner 執行緒");
}

#[tauri::command]
pub fn get_hot_corner_config(state: tauri::State<'_, SharedConfig>) -> HotCornerConfig {
    state.lock().unwrap().clone()
}

#[tauri::command]
pub fn set_hot_corner_config(
    state: tauri::State<'_, SharedConfig>,
    config: HotCornerConfig,
) -> Result<(), String> {
    if config.edge_px == 0 || config.edge_px > 100 {
        return Err("edgePx 需介於 1~100".into());
    }
    if config.dwell_ms > 5000 {
        return Err("dwellMs 不可超過 5000".into());
    }
    *state.lock().unwrap() = config;
    Ok(())
}
