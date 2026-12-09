use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize};

use crate::geometry::{corner_zone, place_in_corner, Rect};
use crate::hot_corner::{SharedConfig, TriggerPayload};
use crate::debuglog;
use crate::platform::{self, cursor_info};
use crate::trigger::DwellTrigger;

pub const EVENT_SHOWN: &str = "popup-shown";
pub const EVENT_HIDING: &str = "popup-hiding";

/// 視窗邏輯尺寸與邊距
const WIN_W: f64 = 420.0;
const WIN_H: f64 = 560.0;
const MARGIN: f64 = 12.0;
/// 游標離開後多久才收起;給游標從螢幕角落移到視窗的時間
const LEAVE_GRACE: Duration = Duration::from_millis(500);
/// 收起前留給前端播放滑出動畫的時間
const HIDE_ANIM: Duration = Duration::from_millis(180);
const WATCH_INTERVAL: Duration = Duration::from_millis(60);

/// 關閉方式
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum CloseMode {
    /// 滑鼠移開視窗即自動收起(預設)
    #[default]
    Leave,
    /// 只有按 ×(或再按一次快捷鍵、點系統匣圖示)才收起;複製後也不收起,可連續複製
    Button,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PopupSettings {
    pub close_mode: CloseMode,
}

/// 是什麼叫出視窗
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ShowSource {
    /// 游標停在熱角:游標本來就在角落,離開判斷可立即開始
    HotCorner,
    /// 快捷鍵、系統匣、再次執行程式:使用者明確要求,即使前景是全螢幕程式也顯示;
    /// 游標可能在螢幕任何位置,所以要等游標先進入視窗一次,才開始「移開即關」的判斷
    Explicit,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ShownPayload {
    close_mode: CloseMode,
}

#[derive(Default)]
pub struct PopupState {
    visible: AtomicBool,
    /// 關閉方式為「按 × 關閉」
    manual_close: AtomicBool,
    /// 前端在拖曳檔案到其他程式時設為 true,避免游標離開視窗而被收起
    hold: AtomicBool,
    /// 最近一次前端回報的主題是否為淺色(預設 false = 深色),每次彈出時用來重新套用毛玻璃染色
    light: AtomicBool,
    /// 螢幕取色中:熱角、快捷鍵都不顯示視窗,避免蓋住取色畫面或被截進去
    picking: AtomicBool,
}

pub type SharedPopup = Arc<PopupState>;

impl PopupState {
    pub fn set_close_mode(&self, mode: CloseMode) {
        self.manual_close.store(mode == CloseMode::Button, Ordering::SeqCst);
    }

    pub fn close_mode(&self) -> CloseMode {
        if self.manual_close.load(Ordering::SeqCst) { CloseMode::Button } else { CloseMode::Leave }
    }

    pub fn is_visible(&self) -> bool {
        self.visible.load(Ordering::SeqCst)
    }

    /// 開始取色;已經在取色中則回傳 false
    pub fn begin_picking(&self) -> bool {
        !self.picking.swap(true, Ordering::SeqCst)
    }

    pub fn end_picking(&self) {
        self.picking.store(false, Ordering::SeqCst);
    }
}

pub fn setup_window(app: &AppHandle) {
    #[cfg(windows)]
    if let Some(w) = app.get_webview_window("main") {
        if let Ok(hwnd) = w.hwnd() {
            platform::make_no_activate(hwnd.0 as _);
            platform::round_corners(hwnd.0 as _);
            platform::keep_frame_active(hwnd.0 as _);
        }
    }
    #[cfg(not(windows))]
    let _ = app;
}

/// 定位後在不搶焦點的情況下顯示。熱角觸發時會略過全螢幕程式。
pub fn show(app: &AppHandle, popup: &SharedPopup, payload: &TriggerPayload, source: ShowSource) {
    if popup.visible.load(Ordering::SeqCst) || popup.picking.load(Ordering::SeqCst) {
        return;
    }
    if source == ShowSource::HotCorner && platform::fullscreen_app_active() {
        return;
    }
    let Some(win) = app.get_webview_window("main") else { return };

    let s = payload.scale;
    let rect = place_in_corner(
        payload.work_area,
        payload.corner,
        (WIN_W * s).round() as i32,
        (WIN_H * s).round() as i32,
        (MARGIN * s).round() as i32,
    );
    let (app2, popup2, win2) = (app.clone(), popup.clone(), win.clone());
    let payload2 = payload.clone();
    let _ = app.run_on_main_thread(move || {
        // 先定位再改尺寸,最後再定位一次:跨不同 DPI 螢幕時系統會重算尺寸
        let pos = PhysicalPosition::new(rect.left, rect.top);
        let size = PhysicalSize::new(rect.width() as u32, rect.height() as u32);
        let _ = win2.set_position(pos);
        let _ = win2.set_size(size);
        let _ = win2.set_position(pos);
        // 每次顯示都重設「暫停自動收起」:即使前端上次漏了結束通知,也不會一直卡住
        popup2.hold.store(false, Ordering::SeqCst);
        #[cfg(windows)]
        if let Ok(hwnd) = win2.hwnd() {
            platform::set_no_activate(hwnd.0 as _, true);
            platform::show_no_activate(hwnd.0 as _);
            let before = platform::frame_state(hwnd.0 as _);
            // 材質只在「標題列啟用」時才是毛玻璃,未啟用時會變成純色灰底。
            // 視窗刻意不取得焦點,所以每次顯示後都強制送一次「啟用」;重複呼叫無害
            platform::keep_frame_active(hwnd.0 as _);
            debuglog::log(&format!("show before[{before}] after[{}]", platform::frame_state(hwnd.0 as _)));
        }
        #[cfg(not(windows))]
        let _ = win2.show();
        // 每次顯示都重新套用材質與深淺色:tao 在系統主題變更時會改寫視窗的深淺色屬性
        apply_vibrancy(&app2, !popup2.light.load(Ordering::SeqCst), false);
        popup2.visible.store(true, Ordering::SeqCst);
        let mode = popup2.close_mode();
        let _ = app2.emit(EVENT_SHOWN, ShownPayload { close_mode: mode });
        if mode == CloseMode::Leave {
            spawn_leave_watcher(app2.clone(), popup2.clone(), payload2, rect, source == ShowSource::Explicit);
        }
    });
}

/// 不是由熱區觸發(系統匣、再次啟動)時,以游標所在螢幕與設定的角落顯示。
/// 快捷鍵、系統匣等明確要求時呼叫:在游標所在螢幕、依設定的角落顯示。
pub fn show_at_cursor(app: &AppHandle, popup: &SharedPopup, config: &SharedConfig) {
    let Some(info) = cursor_info() else { return };
    let payload = TriggerPayload {
        corner: config.lock().unwrap().corner,
        monitor: info.monitor,
        work_area: info.work_area,
        scale: info.scale,
        cursor: (info.x, info.y),
    };
    show(app, popup, &payload, ShowSource::Explicit);
}

/// 開著就關、關著就開(快捷鍵、系統匣左鍵)。
pub fn toggle_at_cursor(app: &AppHandle, popup: &SharedPopup, config: &SharedConfig) {
    if popup.is_visible() {
        hide(app, popup);
    } else {
        show_at_cursor(app, popup, config);
    }
}

/// 視窗顯示期間監看游標;離開「視窗 + 熱區 + 兩者之間」的範圍超過寬限時間就收起。
/// `arm_on_enter`:游標先進入視窗一次才開始判斷離開(快捷鍵叫出時游標可能在任何地方)。
fn spawn_leave_watcher(app: AppHandle, popup: SharedPopup, payload: TriggerPayload, win: Rect, arm_on_enter: bool) {
    let config: SharedConfig = app.state::<SharedConfig>().inner().clone();
    thread::spawn(move || {
        let cfg = config.lock().unwrap().clone();
        let edge = ((cfg.edge_px as f64 * payload.scale).round() as i32).max(1);
        let zone = corner_zone(payload.monitor, payload.corner, edge);
        // 範圍 = 視窗 + 熱區 + 觸發當下的游標位置(系統匣點擊時游標在工作列),及其間路徑
        let (cx, cy) = payload.cursor;
        let at_cursor = Rect { left: cx - 4, top: cy - 4, right: cx + 5, bottom: cy + 5 };
        let win_area = win.inflate((8.0 * payload.scale) as i32);
        let inner = win_area.union(zone).union(at_cursor);

        let mut armed = !arm_on_enter;
        let mut leave = DwellTrigger::new(LEAVE_GRACE);
        loop {
            thread::sleep(WATCH_INTERVAL);
            // 視窗已收起,或設定改成「按 × 關閉」:停止監看
            if !popup.visible.load(Ordering::SeqCst) || popup.manual_close.load(Ordering::SeqCst) {
                return;
            }
            let cursor = cursor_info();
            if !armed {
                armed = cursor.map(|c| win_area.contains(c.x, c.y)).unwrap_or(false);
                continue;
            }
            let outside = match cursor {
                Some(c) => !inner.contains(c.x, c.y),
                None => false,
            };
            let outside = outside && !popup.hold.load(Ordering::SeqCst);
            if leave.update(outside, Instant::now()) {
                hide(&app, &popup);
                return;
            }
        }
    });
}

pub fn hide(app: &AppHandle, popup: &SharedPopup) {
    if !popup.visible.swap(false, Ordering::SeqCst) {
        return;
    }
    let _ = app.emit(EVENT_HIDING, ());
    let app = app.clone();
    let popup = popup.clone();
    thread::spawn(move || {
        thread::sleep(HIDE_ANIM);
        // 顯示是用原生 API 繞過 Tauri 的(為了不搶焦點),Tauri 因此以為視窗一直是隱藏的,
        // 呼叫它的 hide() 會被判定為「沒有變化」而什麼都不做。隱藏也必須走原生 API。
        let app2 = app.clone();
        let _ = app.run_on_main_thread(move || {
            // 滑出動畫期間若又被觸發顯示,就不能把新顯示的視窗關掉
            if popup.visible.load(Ordering::SeqCst) {
                return;
            }
            let Some(w) = app2.get_webview_window("main") else { return };
            #[cfg(windows)]
            if let Ok(hwnd) = w.hwnd() {
                platform::hide_window(hwnd.0 as _);
            }
            #[cfg(not(windows))]
            let _ = w.hide();
        });
    });
}

impl PopupState {
    pub fn set_hold(&self, hold: bool) {
        self.hold.store(hold, Ordering::SeqCst);
    }
}

#[tauri::command]
pub fn set_popup_hold(state: tauri::State<'_, SharedPopup>, hold: bool) {
    state.hold.store(hold, Ordering::SeqCst);
}

#[tauri::command]
pub fn hide_popup(app: AppHandle, state: tauri::State<'_, SharedPopup>) {
    hide(&app, state.inner());
}

/// 套用毛玻璃(Acrylic)。`clear` 為 true 時先清除舊效果(換主題用);
/// 每次彈出時重新套用則不清除,避免閃爍。成功回傳 true。
fn apply_vibrancy(app: &AppHandle, dark: bool, clear: bool) -> bool {
    #[cfg(windows)]
    {
        let Some(win) = app.get_webview_window("main") else { return false };
        // Win11 22H2+ 上 apply_acrylic 會套用系統材質 DWMSBT_TRANSIENTWINDOW,
        // 染色由視窗的深淺色屬性決定;Win10 則用 tint 參數
        if let Ok(hwnd) = win.hwnd() {
            platform::set_dark_mode(hwnd.0 as _, dark);
        }
        let tint = if dark { (20, 20, 24, 110) } else { (246, 246, 250, 140) };
        if clear {
            let _ = window_vibrancy::clear_acrylic(&win);
        }
        // Acrylic 需要 Win10 1803+;更舊的系統退回一般模糊
        return window_vibrancy::apply_acrylic(&win, Some(tint)).is_ok()
            || window_vibrancy::apply_blur(&win, Some(tint)).is_ok();
    }
    #[cfg(not(windows))]
    {
        let _ = (app, dark, clear);
        false
    }
}

/// 前端回報主題並要求套用毛玻璃;成功回傳 true,前端據此決定是否改用 CSS 備援底色。
#[tauri::command]
pub fn set_vibrancy(app: AppHandle, state: tauri::State<'_, SharedPopup>, dark: bool) -> bool {
    state.light.store(!dark, Ordering::SeqCst);
    let _ = app.emit_to("settings", "theme-changed", dark);
    apply_vibrancy(&app, dark, true)
}

/// 搜尋框需要鍵盤時,暫時讓視窗可取得焦點;結束後恢復不搶焦點。
/// 這是使用者主動點擊搜尋框才會發生,一般的點選縮圖不會取得焦點。
#[tauri::command]
pub fn set_popup_focusable(app: AppHandle, focusable: bool) {
    #[cfg(windows)]
    if let Some(win) = app.get_webview_window("main") {
        if let Ok(hwnd) = win.hwnd() {
            platform::set_no_activate(hwnd.0 as _, !focusable);
        }
        if focusable {
            // 同樣用原生 API:Tauri 不知道視窗已被我們顯示,set_focus 可能被略過
            if let Ok(hwnd) = win.hwnd() {
                platform::focus_window(hwnd.0 as _);
            }
        }
    }
    #[cfg(not(windows))]
    let _ = (app, focusable);
}
