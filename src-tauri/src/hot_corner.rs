use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::geometry::{in_corner, Corner, Rect};
use crate::platform::{cursor_info, CursorInfo};
use crate::popup::{self, SharedPopup};
use crate::trigger::DwellTrigger;

pub const EVENT_TRIGGERED: &str = "hot-corner-triggered";
const POLL_INTERVAL: Duration = Duration::from_millis(60);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct HotCornerConfig {
    /// 是否啟用游標停在角落自動彈出;關閉時仍可用快捷鍵或系統匣開啟
    pub enabled: bool,
    /// 前景有全螢幕程式蓋滿「游標所在螢幕」時暫停熱角(不影響另一顆螢幕)
    pub skip_fullscreen: bool,
    pub corner: Corner,
    /// 熱區邊長(邏輯像素,會依螢幕縮放換算成實體像素)
    pub edge_px: u32,
    /// 需連續停留的毫秒數
    pub dwell_ms: u64,
}

impl Default for HotCornerConfig {
    fn default() -> Self {
        Self { enabled: true, skip_fullscreen: true, corner: Corner::BottomRight, edge_px: 5, dwell_ms: 250 }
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

/// 依設定與游標位置更新停留狀態機;達觸發條件時回傳彈出所需的資訊。
/// 停用熱角時會重設狀態機,重新啟用後需重新計時,避免立即誤觸。
fn evaluate(trigger: &mut DwellTrigger, cfg: &HotCornerConfig, info: Option<CursorInfo>, now: Instant) -> Option<TriggerPayload> {
    if !cfg.enabled {
        trigger.update(false, now);
        return None;
    }
    trigger.set_dwell(Duration::from_millis(cfg.dwell_ms));
    let info = match info {
        Some(info) => info,
        None => {
            trigger.update(false, now);
            return None;
        }
    };
    // 熱區邊長依螢幕縮放換算,至少 1 實體像素
    let edge = ((cfg.edge_px as f64 * info.scale).round() as i32).max(1);
    let inside = in_corner(info.x, info.y, info.monitor, cfg.corner, edge);
    if trigger.update(inside, now) {
        Some(TriggerPayload {
            corner: cfg.corner,
            monitor: info.monitor,
            work_area: info.work_area,
            scale: info.scale,
            cursor: (info.x, info.y),
        })
    } else {
        None
    }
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
                let info = if cfg.enabled { cursor_info() } else { None };
                if let Some(payload) = evaluate(&mut trigger, &cfg, info, Instant::now()) {
                    if cfg.skip_fullscreen {
                        if let Some(class) = crate::platform::fullscreen_window_on(payload.monitor) {
                            crate::debuglog::log(&format!("hot-corner skipped: fullscreen class={class}"));
                            continue;
                        }
                    }
                    let _ = app.emit(EVENT_TRIGGERED, payload.clone());
                    popup::show(&app, &popup, &payload, popup::ShowSource::HotCorner);
                }
            }
        })
        .expect("無法啟動 hot-corner 執行緒");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cursor_at(x: i32, y: i32) -> CursorInfo {
        let screen = Rect { left: 0, top: 0, right: 1920, bottom: 1080 };
        CursorInfo { x, y, monitor: screen, work_area: screen, scale: 1.0 }
    }

    #[test]
    fn default_is_enabled() {
        let cfg = HotCornerConfig::default();
        assert!(cfg.enabled);
        assert!(cfg.skip_fullscreen);
    }

    #[test]
    fn deserializes_legacy_json_without_enabled() {
        let cfg: HotCornerConfig = serde_json::from_str(r#"{"corner":"top-left","edgePx":8,"dwellMs":300}"#).unwrap();
        assert!(cfg.enabled);
        assert!(cfg.skip_fullscreen);
        assert_eq!(cfg.corner, Corner::TopLeft);
        assert_eq!(cfg.edge_px, 8);
        assert_eq!(cfg.dwell_ms, 300);
    }

    #[test]
    fn deserializes_disabled_flag() {
        let cfg: HotCornerConfig =
            serde_json::from_str(r#"{"enabled":false,"skipFullscreen":false,"corner":"bottom-right","edgePx":5,"dwellMs":250}"#).unwrap();
        assert!(!cfg.enabled);
        assert!(!cfg.skip_fullscreen);
    }

    #[test]
    fn disabled_does_not_trigger_and_resets_dwell() {
        let t0 = Instant::now();
        let mut trigger = DwellTrigger::new(Duration::from_millis(250));
        let mut cfg = HotCornerConfig::default();
        let in_br = Some(cursor_at(1919, 1079));

        // 先停留在角落 200ms(尚未觸發)
        assert!(evaluate(&mut trigger, &cfg, in_br, t0).is_none());
        assert!(evaluate(&mut trigger, &cfg, in_br, t0 + Duration::from_millis(200)).is_none());

        // 停用熱角:即使過了停留時間也不觸發,且會重設計時
        cfg.enabled = false;
        assert!(evaluate(&mut trigger, &cfg, in_br, t0 + Duration::from_millis(300)).is_none());

        // 重新啟用後需重新計滿 250ms 才會觸發
        cfg.enabled = true;
        assert!(evaluate(&mut trigger, &cfg, in_br, t0 + Duration::from_millis(350)).is_none());
        assert!(evaluate(&mut trigger, &cfg, in_br, t0 + Duration::from_millis(550)).is_none());
        assert!(evaluate(&mut trigger, &cfg, in_br, t0 + Duration::from_millis(610)).is_some());
    }
}
