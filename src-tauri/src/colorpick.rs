//! 「工具」分頁的螢幕取色。
//!
//! 流程:收起彈出視窗 → 擷取整個桌面(所有螢幕)並凍結 → 用一個全螢幕的覆蓋視窗顯示凍結的畫面,
//! 游標旁顯示放大鏡 → 使用者點一下取色(Esc 或右鍵取消)→ 複製色碼 → 重新顯示彈出視窗。
//!
//! 用凍結的畫面而不是即時讀取像素:點擊不會穿透到底下的程式,也不會取到放大鏡本身的顏色。
//! 覆蓋視窗在獨立的執行緒建立並跑自己的訊息迴圈,不影響 Tauri 主執行緒。

use std::thread;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::colorlogic;
use crate::debuglog;
use crate::hot_corner::SharedConfig;
use crate::popup::{self, SharedPopup};

pub const EVENT_PICKED: &str = "color-picked";
pub const EVENT_FAILED: &str = "color-pick-failed";

/// 收起彈出視窗後等多久才擷取畫面(收起動畫 180ms,再留一點餘裕),避免截到自己
const WAIT_FOR_HIDE: Duration = Duration::from_millis(380);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Picked {
    hex: String,
    r: u8,
    g: u8,
    b: u8,
}

/// 啟動螢幕取色(可由工具分頁按鈕或全域快捷鍵呼叫)。
/// `reopen_on_cancel`:使用者按 Esc/右鍵取消時是否仍要顯示彈出視窗。
pub fn trigger(app: &AppHandle, reopen_on_cancel: bool) {
    let popup = app.state::<SharedPopup>().inner().clone();
    // 已經在取色或取字中(例如連按兩次):忽略
    if !popup.begin_picking() {
        return;
    }
    let config = app.state::<SharedConfig>().inner().clone();
    let was_visible = popup.is_visible();
    if was_visible {
        popup::hide(app, &popup);
    }
    let (app2, popup2, config2) = (app.clone(), popup.clone(), config.clone());
    let spawned = thread::Builder::new().name("color-pick".into()).spawn(move || {
        if was_visible {
            thread::sleep(WAIT_FOR_HIDE);
        }
        let result = picker::run();
        popup2.end_picking();
        let cancelled = matches!(result, Ok(None));
        match result {
            Ok(Some((r, g, b))) => {
                let hex = colorlogic::hex(r, g, b);
                if let Err(e) = crate::actions::with_clipboard(|c| c.set_text(hex.clone())) {
                    let _ = app2.emit(EVENT_FAILED, e);
                }
                let _ = app2.emit(EVENT_PICKED, Picked { hex, r, g, b });
            }
            Ok(None) => {} // 使用者取消
            Err(e) => {
                debuglog::log(&format!("color pick failed: {e}"));
                let _ = app2.emit(EVENT_FAILED, e);
            }
        }
        // 取色完成/失敗後顯示彈出視窗看結果;取消時只有原本開著視窗才重新顯示
        if !cancelled || was_visible || reopen_on_cancel {
            popup::show_at_cursor(&app2, &popup2, &config2);
        }
    });
    if spawned.is_err() {
        popup.end_picking();
        let _ = app.emit(EVENT_FAILED, "無法開始取色".to_string());
        popup::show_at_cursor(app, &popup, &config);
    }
}

#[tauri::command]
pub fn pick_screen_color(app: AppHandle, _popup: State<'_, SharedPopup>, _config: State<'_, SharedConfig>) {
    trigger(&app, true);
}

#[cfg(not(windows))]
mod picker {
    pub fn run() -> Result<Option<(u8, u8, u8)>, String> {
        Err("目前平台不支援螢幕取色".into())
    }
}

#[cfg(windows)]
mod picker {
    use std::cell::RefCell;
    use std::ffi::c_void;
    use std::mem::{size_of, zeroed};
    use std::ptr::{null, null_mut};

    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
    use windows_sys::Win32::Graphics::Gdi::*;
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::UI::HiDpi::{SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        RegisterHotKey, UnregisterHotKey, MOD_NOREPEAT, VK_DOWN, VK_ESCAPE, VK_LEFT, VK_RETURN, VK_RIGHT, VK_SPACE, VK_UP,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    use crate::colorlogic::{self, PanelLayout, SAMPLE};
    use crate::geometry::Rect;
    use crate::platform;

    const CLASS: &str = "CornerShotsColorPicker";
    /// 視窗沒拿到鍵盤焦點時,仍能用 Esc 取消
    const HOTKEY_ESC: i32 = 0x4353;

    /// 凍結的桌面畫面(32 位元 DIB,由上而下)
    struct Frozen {
        dc: HDC,
        bmp: HBITMAP,
        old: HGDIOBJ,
        bits: *const u8,
        w: i32,
        h: i32,
    }

    impl Frozen {
        fn pixel(&self, x: i32, y: i32) -> Option<(u8, u8, u8)> {
            if x < 0 || y < 0 || x >= self.w || y >= self.h {
                return None;
            }
            let i = (y as usize * self.w as usize + x as usize) * 4;
            // DIB 的位元組順序是 B, G, R, A
            unsafe { Some((*self.bits.add(i + 2), *self.bits.add(i + 1), *self.bits.add(i))) }
        }
    }

    impl Drop for Frozen {
        fn drop(&mut self) {
            unsafe {
                SelectObject(self.dc, self.old);
                DeleteObject(self.bmp);
                DeleteDC(self.dc);
            }
        }
    }

    struct Picker {
        frozen: Frozen,
        /// 覆蓋視窗左上角的螢幕座標(虛擬桌面可能有負座標)
        origin: (i32, i32),
        /// 游標位置(覆蓋視窗的客戶區座標 = 凍結畫面的像素座標)
        cursor: (i32, i32),
        /// 目前面板的位置與版面
        panel: Option<(Rect, PanelLayout)>,
        result: Option<(u8, u8, u8)>,
        done: bool,
    }

    thread_local! {
        static STATE: RefCell<Option<Picker>> = const { RefCell::new(None) };
    }

    /// 存取狀態;正在被使用(重入)時直接略過,不會 panic
    fn with_picker<R>(f: impl FnOnce(&mut Picker) -> R) -> Option<R> {
        STATE.with(|s| s.try_borrow_mut().ok().and_then(|mut g| g.as_mut().map(f)))
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    const fn rgb(r: u8, g: u8, b: u8) -> u32 {
        r as u32 | (g as u32) << 8 | (b as u32) << 16
    }

    fn to_rect(r: Rect) -> RECT {
        RECT { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
    }

    fn point_of(lp: LPARAM) -> (i32, i32) {
        ((lp & 0xFFFF) as u16 as i16 as i32, ((lp >> 16) & 0xFFFF) as u16 as i16 as i32)
    }

    fn capture(x: i32, y: i32, w: i32, h: i32) -> Result<Frozen, String> {
        unsafe {
            let screen = GetDC(null_mut());
            if screen.is_null() {
                return Err("無法讀取螢幕".into());
            }
            let dc = CreateCompatibleDC(screen);
            let mut bmi: BITMAPINFO = zeroed();
            bmi.bmiHeader.biSize = size_of::<BITMAPINFOHEADER>() as u32;
            bmi.bmiHeader.biWidth = w;
            bmi.bmiHeader.biHeight = -h; // 負值 = 由上而下
            bmi.bmiHeader.biPlanes = 1;
            bmi.bmiHeader.biBitCount = 32;
            bmi.bmiHeader.biCompression = BI_RGB;
            let mut bits: *mut c_void = null_mut();
            let bmp = CreateDIBSection(screen, &bmi, DIB_RGB_COLORS, &mut bits, null_mut(), 0);
            if dc.is_null() || bmp.is_null() || bits.is_null() {
                if !bmp.is_null() {
                    DeleteObject(bmp);
                }
                if !dc.is_null() {
                    DeleteDC(dc);
                }
                ReleaseDC(null_mut(), screen);
                return Err("記憶體不足,無法擷取螢幕畫面".into());
            }
            let old = SelectObject(dc, bmp);
            // CAPTUREBLT:連同半透明(分層)視窗一起擷取
            let ok = BitBlt(dc, 0, 0, w, h, screen, x, y, SRCCOPY | CAPTUREBLT);
            ReleaseDC(null_mut(), screen);
            GdiFlush();
            let frozen = Frozen { dc, bmp, old, bits: bits as *const u8, w, h };
            if ok == 0 {
                return Err("無法擷取螢幕畫面".into());
            }
            Ok(frozen)
        }
    }

    /// 執行取色,直到使用者點擊或取消。回傳 None 表示取消。
    pub fn run() -> Result<Option<(u8, u8, u8)>, String> {
        unsafe {
            // 以實體像素處理所有螢幕(程式本身已是 Per-Monitor V2,這裡再保險設定一次)
            SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
            let vx = GetSystemMetrics(SM_XVIRTUALSCREEN);
            let vy = GetSystemMetrics(SM_YVIRTUALSCREEN);
            let vw = GetSystemMetrics(SM_CXVIRTUALSCREEN);
            let vh = GetSystemMetrics(SM_CYVIRTUALSCREEN);
            if vw <= 0 || vh <= 0 {
                return Err("無法取得螢幕範圍".into());
            }
            let frozen = capture(vx, vy, vw, vh)?;

            let hinst = GetModuleHandleW(null());
            let class = wide(CLASS);
            let wc = WNDCLASSEXW {
                cbSize: size_of::<WNDCLASSEXW>() as u32,
                style: 0,
                lpfnWndProc: Some(wndproc),
                cbClsExtra: 0,
                cbWndExtra: 0,
                hInstance: hinst,
                hIcon: null_mut(),
                hCursor: LoadCursorW(null_mut(), IDC_CROSS),
                hbrBackground: null_mut(),
                lpszMenuName: null(),
                lpszClassName: class.as_ptr(),
                hIconSm: null_mut(),
            };
            // 第二次取色時類別已註冊過,失敗可忽略
            RegisterClassExW(&wc);

            let mut pt = POINT { x: 0, y: 0 };
            GetCursorPos(&mut pt);
            STATE.with(|s| {
                *s.borrow_mut() = Some(Picker {
                    frozen,
                    origin: (vx, vy),
                    cursor: (pt.x - vx, pt.y - vy),
                    panel: None,
                    result: None,
                    done: false,
                })
            });

            let hwnd = CreateWindowExW(
                WS_EX_TOPMOST | WS_EX_TOOLWINDOW,
                class.as_ptr(),
                null(),
                WS_POPUP,
                vx,
                vy,
                vw,
                vh,
                null_mut(),
                null_mut(),
                hinst,
                null(),
            );
            if hwnd.is_null() {
                STATE.with(|s| s.borrow_mut().take());
                return Err("無法建立取色視窗".into());
            }
            let hotkey = RegisterHotKey(hwnd, HOTKEY_ESC, MOD_NOREPEAT, VK_ESCAPE as u32) != 0;
            ShowWindow(hwnd, SW_SHOW);
            SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
            SetForegroundWindow(hwnd);
            // 游標不動時系統不會更新游標形狀,先直接設成十字
            SetCursor(LoadCursorW(null_mut(), IDC_CROSS));
            update_panel(hwnd);

            let mut msg: MSG = zeroed();
            loop {
                let done = STATE.with(|s| s.borrow().as_ref().map(|p| p.done).unwrap_or(true));
                if done {
                    break;
                }
                let r = GetMessageW(&mut msg, null_mut(), 0, 0);
                if r == 0 || r == -1 {
                    break;
                }
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }

            if hotkey {
                UnregisterHotKey(hwnd, HOTKEY_ESC);
            }
            DestroyWindow(hwnd);
            let picker = STATE.with(|s| s.borrow_mut().take());
            Ok(picker.and_then(|p| p.result))
        }
    }

    fn finish(at: Option<(i32, i32)>) {
        with_picker(|p| {
            p.result = at.and_then(|(x, y)| p.frozen.pixel(x, y));
            p.done = true;
        });
    }

    /// 依游標位置重新計算面板,並要求重繪舊位置與新位置
    fn update_panel(hwnd: HWND) {
        let info = platform::cursor_info();
        let changed = with_picker(|p| {
            let (scale, bounds) = match info {
                Some(i) => (
                    i.scale,
                    Rect {
                        left: i.monitor.left - p.origin.0,
                        top: i.monitor.top - p.origin.1,
                        right: i.monitor.right - p.origin.0,
                        bottom: i.monitor.bottom - p.origin.1,
                    },
                ),
                None => (1.0, Rect { left: 0, top: 0, right: p.frozen.w, bottom: p.frozen.h }),
            };
            let layout = PanelLayout::new(scale);
            let rect = colorlogic::panel_rect(p.cursor, bounds, layout.w, layout.h, layout.gap);
            let old = p.panel.replace((rect, layout)).map(|(r, _)| r);
            (old, rect)
        });
        if let Some((old, new)) = changed {
            unsafe {
                if let Some(o) = old {
                    InvalidateRect(hwnd, &to_rect(o), 0);
                }
                InvalidateRect(hwnd, &to_rect(new), 0);
            }
        }
    }

    fn nudge(dx: i32, dy: i32) {
        unsafe {
            let mut pt = POINT { x: 0, y: 0 };
            if GetCursorPos(&mut pt) != 0 {
                SetCursorPos(pt.x + dx, pt.y + dy);
            }
        }
    }

    unsafe extern "system" fn wndproc(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
        match msg {
            WM_ERASEBKGND => 1,
            WM_PAINT => {
                paint(hwnd);
                0
            }
            WM_MOUSEMOVE => {
                let p = point_of(lp);
                with_picker(|pk| pk.cursor = p);
                update_panel(hwnd);
                0
            }
            // 在「放開」時才結束:按下時就關掉覆蓋視窗的話,放開的訊息會落到底下的程式
            // (右鍵放開會在底下的程式跳出右鍵選單)
            WM_LBUTTONUP => {
                finish(Some(point_of(lp)));
                0
            }
            WM_RBUTTONUP => {
                finish(None);
                0
            }
            WM_LBUTTONDOWN | WM_RBUTTONDOWN => 0,
            WM_KEYDOWN => {
                match wp as u16 {
                    VK_ESCAPE => finish(None),
                    VK_RETURN | VK_SPACE => {
                        let at = with_picker(|p| p.cursor);
                        finish(at);
                    }
                    VK_LEFT => nudge(-1, 0),
                    VK_RIGHT => nudge(1, 0),
                    VK_UP => nudge(0, -1),
                    VK_DOWN => nudge(0, 1),
                    _ => {}
                }
                0
            }
            WM_HOTKEY => {
                finish(None);
                0
            }
            _ => DefWindowProcW(hwnd, msg, wp, lp),
        }
    }

    unsafe fn paint(hwnd: HWND) {
        let mut ps: PAINTSTRUCT = zeroed();
        let hdc = BeginPaint(hwnd, &mut ps);
        let rc = ps.rcPaint;
        let (w, h) = (rc.right - rc.left, rc.bottom - rc.top);
        if !hdc.is_null() && w > 0 && h > 0 {
            STATE.with(|s| {
                let Ok(guard) = s.try_borrow() else { return };
                let Some(p) = guard.as_ref() else { return };
                // 先畫到離屏緩衝再一次貼上,移動時不閃爍
                let buf = CreateCompatibleDC(hdc);
                let bmp = CreateCompatibleBitmap(hdc, w, h);
                if buf.is_null() || bmp.is_null() {
                    if !bmp.is_null() {
                        DeleteObject(bmp);
                    }
                    if !buf.is_null() {
                        DeleteDC(buf);
                    }
                    return;
                }
                let old = SelectObject(buf, bmp);
                SetViewportOrgEx(buf, -rc.left, -rc.top, null_mut());
                BitBlt(buf, rc.left, rc.top, w, h, p.frozen.dc, rc.left, rc.top, SRCCOPY);
                let area = Rect { left: rc.left, top: rc.top, right: rc.right, bottom: rc.bottom };
                if let Some((panel, layout)) = p.panel {
                    if colorlogic::intersects(panel, area) {
                        draw_panel(buf, p, panel, &layout);
                    }
                }
                SetViewportOrgEx(buf, 0, 0, null_mut());
                BitBlt(hdc, rc.left, rc.top, w, h, buf, 0, 0, SRCCOPY);
                SelectObject(buf, old);
                DeleteObject(bmp);
                DeleteDC(buf);
            });
        }
        EndPaint(hwnd, &ps);
    }

    unsafe fn fill(dc: HDC, r: RECT, color: u32) {
        SetDCBrushColor(dc, color);
        FillRect(dc, &r, GetStockObject(DC_BRUSH));
    }

    unsafe fn frame(dc: HDC, r: RECT, color: u32) {
        SetDCBrushColor(dc, color);
        FrameRect(dc, &r, GetStockObject(DC_BRUSH));
    }

    unsafe fn font(size: i32, weight: i32) -> HFONT {
        let face = wide("Microsoft JhengHei UI");
        CreateFontW(
            -size, 0, 0, 0, weight, 0, 0, 0,
            DEFAULT_CHARSET as _, OUT_DEFAULT_PRECIS as _, CLIP_DEFAULT_PRECIS as _, CLEARTYPE_QUALITY as _,
            0, face.as_ptr(),
        )
    }

    unsafe fn text(dc: HDC, x: i32, y: i32, s: &str, f: HFONT, color: u32) {
        let w: Vec<u16> = s.encode_utf16().collect();
        let old = SelectObject(dc, f);
        SetTextColor(dc, color);
        TextOutW(dc, x, y, w.as_ptr(), w.len() as i32);
        SelectObject(dc, old);
    }

    /// 放大鏡面板:放大的像素格、中央格的外框、色碼與操作說明
    unsafe fn draw_panel(dc: HDC, p: &Picker, panel: Rect, l: &PanelLayout) {
        let px = |v: f64| ((v * l.scale).round() as i32).max(1);
        // 背景與外框(圓角)
        SelectObject(dc, GetStockObject(DC_BRUSH));
        SelectObject(dc, GetStockObject(DC_PEN));
        SetDCBrushColor(dc, rgb(32, 32, 36));
        SetDCPenColor(dc, rgb(96, 96, 104));
        let radius = px(8.0);
        RoundRect(dc, panel.left, panel.top, panel.right, panel.bottom, radius, radius);

        // 放大的像素格
        let (mx, my) = (panel.left + l.pad, panel.top + l.pad);
        let half = SAMPLE / 2;
        for j in 0..SAMPLE {
            for i in 0..SAMPLE {
                let c = p.frozen.pixel(p.cursor.0 - half + i, p.cursor.1 - half + j).map(|(r, g, b)| rgb(r, g, b)).unwrap_or(rgb(48, 48, 52));
                let x = mx + i * l.cell;
                let y = my + j * l.cell;
                fill(dc, RECT { left: x, top: y, right: x + l.cell, bottom: y + l.cell }, c);
            }
        }
        frame(dc, RECT { left: mx - 1, top: my - 1, right: mx + l.mag + 1, bottom: my + l.mag + 1 }, rgb(96, 96, 104));
        // 中央格:白色外框 + 黑色內框,在任何顏色上都看得到
        let (cx, cy) = (mx + half * l.cell, my + half * l.cell);
        frame(dc, RECT { left: cx - 1, top: cy - 1, right: cx + l.cell + 1, bottom: cy + l.cell + 1 }, rgb(255, 255, 255));
        frame(dc, RECT { left: cx, top: cy, right: cx + l.cell, bottom: cy + l.cell }, rgb(0, 0, 0));

        // 文字:色碼、RGB、操作說明
        let (r, g, b) = p.frozen.pixel(p.cursor.0, p.cursor.1).unwrap_or((0, 0, 0));
        SetBkMode(dc, TRANSPARENT as _);
        let ty = my + l.mag + l.pad;
        let sw = px(14.0);
        let swatch = RECT { left: mx, top: ty + (l.line - sw) / 2, right: mx + sw, bottom: ty + (l.line - sw) / 2 + sw };
        fill(dc, swatch, rgb(r, g, b));
        frame(dc, swatch, rgb(160, 160, 168));
        let big = font(px(14.0), 600);
        let small = font(px(12.0), 400);
        text(dc, swatch.right + px(6.0), ty + px(1.0), &colorlogic::hex(r, g, b), big, rgb(244, 244, 246));
        text(dc, mx, ty + l.line + px(1.0), &format!("RGB {r}, {g}, {b}"), small, rgb(210, 210, 216));
        text(dc, mx, ty + l.line * 2 + px(1.0), "點擊取色 · Esc 取消", small, rgb(150, 150, 158));
        DeleteObject(big);
        DeleteObject(small);
    }
}
