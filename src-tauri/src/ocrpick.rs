//! 「工具」分頁的螢幕取字(離線 OCR)。
//!
//! 流程:收起彈出視窗 → 擷取整個桌面(所有螢幕)並凍結 → 全螢幕覆蓋視窗(未選區微暗,框選區原色高亮)
//! → 拖曳框選文字區域(Esc 或右鍵取消)→ 立即關閉覆蓋層 → 裁切後交給 Windows 內建
//! `Windows.Media.Ocr` 離線辨識 → 自動複製辨識文字 → 重新顯示彈出視窗。

use std::thread;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::debuglog;
use crate::hot_corner::SharedConfig;
use crate::popup::{self, SharedPopup};

pub const EVENT_PICKED: &str = "ocr-picked";
pub const EVENT_FAILED: &str = "ocr-failed";

/// 收起彈出視窗後等多久才擷取畫面(收起動畫 180ms,再留一點餘裕),避免截到自己
const WAIT_FOR_HIDE: Duration = Duration::from_millis(380);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Picked {
    text: String,
}

/// 啟動螢幕取字(可由工具分頁按鈕或全域快捷鍵呼叫)。
/// `reopen_on_cancel`:使用者按 Esc/右鍵取消時是否仍要顯示彈出視窗(從介面點按鈕為 true,由快捷鍵直接呼叫且原本未開啟時為 false)。
pub fn trigger(app: &AppHandle, reopen_on_cancel: bool) {
    let popup = app.state::<SharedPopup>().inner().clone();
    // 已經在取色或取字中:忽略
    if !popup.begin_picking() {
        return;
    }
    let config = app.state::<SharedConfig>().inner().clone();
    let was_visible = popup.is_visible();
    if was_visible {
        popup::hide(app, &popup);
    }
    let (app2, popup2, config2) = (app.clone(), popup.clone(), config.clone());
    let spawned = thread::Builder::new().name("screen-ocr".into()).spawn(move || {
        if was_visible {
            thread::sleep(WAIT_FOR_HIDE);
        }
        let result = picker::run();
        popup2.end_picking();
        let cancelled = matches!(result, Ok(None));
        match result {
            Ok(Some(text)) if text.trim().is_empty() => {
                let _ = app2.emit(EVENT_FAILED, "框選區域內辨識不到文字".to_string());
            }
            Ok(Some(text)) => {
                if let Err(e) = crate::actions::with_clipboard(|c| c.set_text(text.clone())) {
                    let _ = app2.emit(EVENT_FAILED, e);
                }
                let _ = app2.emit(EVENT_PICKED, Picked { text });
            }
            Ok(None) => {} // 使用者取消
            Err(e) => {
                debuglog::log(&format!("screen ocr failed: {e}"));
                let _ = app2.emit(EVENT_FAILED, e);
            }
        }
        // 完成/失敗後顯示彈出視窗呈現結果與提示;取消時只有原本開著視窗才重新顯示
        if !cancelled || was_visible || reopen_on_cancel {
            popup::show_at_cursor(&app2, &popup2, &config2);
        }
    });
    if spawned.is_err() {
        popup.end_picking();
        let _ = app.emit(EVENT_FAILED, "無法開始螢幕取字".to_string());
        popup::show_at_cursor(app, &popup, &config);
    }
}

#[tauri::command]
pub fn pick_screen_ocr(app: AppHandle, _popup: State<'_, SharedPopup>, _config: State<'_, SharedConfig>) {
    trigger(&app, true);
}

#[cfg(not(windows))]
mod picker {
    pub fn run() -> Result<Option<String>, String> {
        Err("目前平台不支援螢幕取字".into())
    }
}

#[cfg(windows)]
mod picker {
    use std::cell::RefCell;
    use std::ffi::c_void;
    use std::mem::{size_of, zeroed};
    use std::ptr::{null, null_mut};

    use windows::Graphics::Imaging::{BitmapAlphaMode, BitmapPixelFormat, SoftwareBitmap};
    use windows::Media::Ocr::OcrEngine;
    use windows::Security::Cryptography::CryptographicBuffer;
    use windows::Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED};
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
    use windows_sys::Win32::Graphics::Gdi::*;
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::UI::HiDpi::{SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        RegisterHotKey, ReleaseCapture, SetCapture, UnregisterHotKey, MOD_NOREPEAT, VK_ESCAPE,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    use crate::colorlogic;
    use crate::geometry::Rect;
    use crate::ocrlogic;
    use crate::platform;

    const CLASS: &str = "CornerShotsScreenOcr";
    const HOTKEY_ESC: i32 = 0x4354;

    /// 凍結的桌面畫面(32 位元由上而下 DIB):原圖 + 預先壓暗的底圖,拖曳時直接 BitBlt 無閃爍也不依賴額外 DLL
    struct Frozen {
        dc: HDC,
        bmp: HBITMAP,
        old: HGDIOBJ,
        bits: *const u8,
        dim_dc: HDC,
        dim_bmp: HBITMAP,
        dim_old: HGDIOBJ,
        w: i32,
        h: i32,
    }

    impl Frozen {
        fn slice(&self) -> &[u8] {
            let len = (self.w as usize) * (self.h as usize) * 4;
            unsafe { std::slice::from_raw_parts(self.bits, len) }
        }
    }

    impl Drop for Frozen {
        fn drop(&mut self) {
            unsafe {
                SelectObject(self.dc, self.old);
                DeleteObject(self.bmp);
                DeleteDC(self.dc);
                SelectObject(self.dim_dc, self.dim_old);
                DeleteObject(self.dim_bmp);
                DeleteDC(self.dim_dc);
            }
        }
    }

    struct Selector {
        frozen: Frozen,
        origin: (i32, i32),
        cursor: (i32, i32),
        anchor: Option<(i32, i32)>,
        /// 目前畫面上的選取框(拖曳中才有,至少 1x1 像素)
        selection: Option<Rect>,
        /// 目前游標旁的提示小條位置
        badge: Option<(Rect, f64)>,
        result: Option<Rect>,
        done: bool,
    }

    thread_local! {
        static STATE: RefCell<Option<Selector>> = const { RefCell::new(None) };
    }

    fn with_selector<R>(f: impl FnOnce(&mut Selector) -> R) -> Option<R> {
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
            let mut bmi: BITMAPINFO = zeroed();
            bmi.bmiHeader.biSize = size_of::<BITMAPINFOHEADER>() as u32;
            bmi.bmiHeader.biWidth = w;
            bmi.bmiHeader.biHeight = -h; // 負值 = 由上而下
            bmi.bmiHeader.biPlanes = 1;
            bmi.bmiHeader.biBitCount = 32;
            bmi.bmiHeader.biCompression = BI_RGB;

            let dc = CreateCompatibleDC(screen);
            let mut bits: *mut c_void = null_mut();
            let bmp = CreateDIBSection(screen, &bmi, DIB_RGB_COLORS, &mut bits, null_mut(), 0);

            let dim_dc = CreateCompatibleDC(screen);
            let mut dim_bits: *mut c_void = null_mut();
            let dim_bmp = CreateDIBSection(screen, &bmi, DIB_RGB_COLORS, &mut dim_bits, null_mut(), 0);

            if dc.is_null() || bmp.is_null() || bits.is_null() || dim_dc.is_null() || dim_bmp.is_null() || dim_bits.is_null() {
                if !bmp.is_null() { DeleteObject(bmp); }
                if !dc.is_null() { DeleteDC(dc); }
                if !dim_bmp.is_null() { DeleteObject(dim_bmp); }
                if !dim_dc.is_null() { DeleteDC(dim_dc); }
                ReleaseDC(null_mut(), screen);
                return Err("記憶體不足,無法擷取螢幕畫面".into());
            }

            let old = SelectObject(dc, bmp);
            let dim_old = SelectObject(dim_dc, dim_bmp);
            let ok = BitBlt(dc, 0, 0, w, h, screen, x, y, SRCCOPY | CAPTUREBLT);
            ReleaseDC(null_mut(), screen);
            GdiFlush();

            let frozen = Frozen { dc, bmp, old, bits: bits as *const u8, dim_dc, dim_bmp, dim_old, w, h };
            if ok == 0 {
                return Err("無法擷取螢幕畫面".into());
            }

            // 一次算好壓暗底圖(約 55% 亮度):未框選區域壓暗,框選區域還原原色高亮
            let len = (w as usize) * (h as usize) * 4;
            let src = std::slice::from_raw_parts(bits as *const u8, len);
            let dst = std::slice::from_raw_parts_mut(dim_bits as *mut u8, len);
            for (s, d) in src.chunks_exact(4).zip(dst.chunks_exact_mut(4)) {
                d[0] = ((s[0] as u16 * 140) >> 8) as u8;
                d[1] = ((s[1] as u16 * 140) >> 8) as u8;
                d[2] = ((s[2] as u16 * 140) >> 8) as u8;
                d[3] = 255;
            }
            Ok(frozen)
        }
    }

    /// 執行框選並呼叫 Windows 內建 OCR;回傳 None 表示取消。
    pub fn run() -> Result<Option<String>, String> {
        let (frozen, rect) = match select_region()? {
            Some(pair) => pair,
            None => return Ok(None),
        };
        let (bgra, w, h) = ocrlogic::crop_bgra(frozen.slice(), frozen.w as usize, frozen.h as usize, rect)
            .ok_or_else(|| "無法裁切框選區域".to_string())?;
        // 釋放凍結畫面(覆蓋視窗在 select_region 內已關閉),再進行辨識
        drop(frozen);
        let text = recognize_bgra(bgra, w, h)?;
        Ok(Some(text))
    }

    fn select_region() -> Result<Option<(Frozen, Rect)>, String> {
        unsafe {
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
            RegisterClassExW(&wc);

            let mut pt = POINT { x: 0, y: 0 };
            GetCursorPos(&mut pt);
            STATE.with(|s| {
                *s.borrow_mut() = Some(Selector {
                    frozen,
                    origin: (vx, vy),
                    cursor: (pt.x - vx, pt.y - vy),
                    anchor: None,
                    selection: None,
                    badge: None,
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
                return Err("無法建立框選視窗".into());
            }
            let hotkey = RegisterHotKey(hwnd, HOTKEY_ESC, MOD_NOREPEAT, VK_ESCAPE as u32) != 0;
            ShowWindow(hwnd, SW_SHOW);
            SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
            SetForegroundWindow(hwnd);
            SetCursor(LoadCursorW(null_mut(), IDC_CROSS));
            update_overlay(hwnd);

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
            let sel = STATE.with(|s| s.borrow_mut().take());
            Ok(sel.and_then(|s| s.result.map(|r| (s.frozen, r))))
        }
    }

    fn current_box(anchor: (i32, i32), cursor: (i32, i32), w: i32, h: i32) -> Option<Rect> {
        let left = anchor.0.min(cursor.0).clamp(0, w);
        let right = anchor.0.max(cursor.0).clamp(0, w);
        let top = anchor.1.min(cursor.1).clamp(0, h);
        let bottom = anchor.1.max(cursor.1).clamp(0, h);
        if right > left && bottom > top {
            Some(Rect { left, top, right, bottom })
        } else {
            None
        }
    }

    /// 更新選取框與游標旁的提示小條,只重繪變動的區域
    fn update_overlay(hwnd: HWND) {
        let info = platform::cursor_info();
        let dirty = with_selector(|s| {
            let (scale, bounds) = match info {
                Some(i) => (
                    i.scale.clamp(0.5, 4.0),
                    Rect {
                        left: i.monitor.left - s.origin.0,
                        top: i.monitor.top - s.origin.1,
                        right: i.monitor.right - s.origin.0,
                        bottom: i.monitor.bottom - s.origin.1,
                    },
                ),
                None => (1.0, Rect { left: 0, top: 0, right: s.frozen.w, bottom: s.frozen.h }),
            };
            let px = |v: f64| ((v * scale).round() as i32).max(1);

            let old_sel = s.selection;
            let new_sel = s.anchor.and_then(|a| current_box(a, s.cursor, s.frozen.w, s.frozen.h));
            s.selection = new_sel;

            let badge_w = if new_sel.is_some() { px(112.0) } else { px(184.0) };
            let badge_h = px(28.0);
            let new_badge = colorlogic::panel_rect(s.cursor, bounds, badge_w, badge_h, px(16.0));
            let old_badge = s.badge.replace((new_badge, scale)).map(|(r, _)| r);

            let pad = px(4.0);
            let sel_dirty = ocrlogic::union_opt(old_sel, new_sel).map(|r| r.inflate(pad));
            let badge_dirty = ocrlogic::union_opt(old_badge, Some(new_badge)).map(|r| r.inflate(2));
            (sel_dirty, badge_dirty)
        });
        if let Some((sel_dirty, badge_dirty)) = dirty {
            unsafe {
                if let Some(r) = sel_dirty {
                    InvalidateRect(hwnd, &to_rect(r), 0);
                }
                if let Some(r) = badge_dirty {
                    InvalidateRect(hwnd, &to_rect(r), 0);
                }
            }
        }
    }

    fn cancel() {
        with_selector(|s| {
            s.result = None;
            s.done = true;
        });
    }

    unsafe extern "system" fn wndproc(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
        match msg {
            WM_ERASEBKGND => 1,
            WM_PAINT => {
                paint(hwnd);
                0
            }
            WM_LBUTTONDOWN => {
                let p = point_of(lp);
                with_selector(|s| {
                    s.anchor = Some(p);
                    s.cursor = p;
                });
                SetCapture(hwnd);
                update_overlay(hwnd);
                0
            }
            WM_MOUSEMOVE => {
                let p = point_of(lp);
                with_selector(|s| s.cursor = p);
                update_overlay(hwnd);
                0
            }
            WM_LBUTTONUP => {
                ReleaseCapture();
                let end = point_of(lp);
                with_selector(|s| {
                    s.result = s.anchor.and_then(|start| ocrlogic::selection_rect(start, end, s.frozen.w, s.frozen.h));
                    s.done = true;
                });
                0
            }
            WM_RBUTTONDOWN => 0,
            WM_RBUTTONUP => {
                ReleaseCapture();
                cancel();
                0
            }
            WM_KEYDOWN => {
                if wp as u16 == VK_ESCAPE {
                    ReleaseCapture();
                    cancel();
                }
                0
            }
            WM_HOTKEY => {
                ReleaseCapture();
                cancel();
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
            STATE.with(|st| {
                let Ok(guard) = st.try_borrow() else { return };
                let Some(s) = guard.as_ref() else { return };
                let buf = CreateCompatibleDC(hdc);
                let bmp = CreateCompatibleBitmap(hdc, w, h);
                if buf.is_null() || bmp.is_null() {
                    if !bmp.is_null() { DeleteObject(bmp); }
                    if !buf.is_null() { DeleteDC(buf); }
                    return;
                }
                let old = SelectObject(buf, bmp);
                SetViewportOrgEx(buf, -rc.left, -rc.top, null_mut());
                // 先貼壓暗後的底圖
                BitBlt(buf, rc.left, rc.top, w, h, s.frozen.dim_dc, rc.left, rc.top, SRCCOPY);
                let area = Rect { left: rc.left, top: rc.top, right: rc.right, bottom: rc.bottom };

                // 框選區貼回原本亮度的畫面並畫上亮藍色外框
                if let Some(sel) = s.selection {
                    if colorlogic::intersects(sel.inflate(3), area) {
                        BitBlt(buf, sel.left, sel.top, sel.width(), sel.height(), s.frozen.dc, sel.left, sel.top, SRCCOPY);
                        let accent = rgb(76, 194, 255);
                        SetDCBrushColor(buf, accent);
                        FrameRect(buf, &to_rect(sel), GetStockObject(DC_BRUSH));
                        FrameRect(buf, &to_rect(sel.inflate(1)), GetStockObject(DC_BRUSH));
                    }
                }

                // 游標旁的提示小條(拖曳前顯示操作說明,拖曳中顯示框選尺寸)
                if let Some((badge, scale)) = s.badge {
                    if colorlogic::intersects(badge, area) {
                        draw_badge(buf, badge, scale, s.selection);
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

    unsafe fn draw_badge(dc: HDC, rect: Rect, scale: f64, sel: Option<Rect>) {
        let px = |v: f64| ((v * scale).round() as i32).max(1);
        SelectObject(dc, GetStockObject(DC_BRUSH));
        SelectObject(dc, GetStockObject(DC_PEN));
        SetDCBrushColor(dc, rgb(32, 32, 36));
        SetDCPenColor(dc, rgb(96, 96, 104));
        let radius = px(6.0);
        RoundRect(dc, rect.left, rect.top, rect.right, rect.bottom, radius, radius);

        let label = match sel {
            Some(r) => format!("{} × {}", r.width(), r.height()),
            None => "拖曳框選文字 · Esc 取消".to_string(),
        };
        let face = wide("Microsoft JhengHei UI");
        let f = CreateFontW(
            -px(12.0), 0, 0, 0, 400, 0, 0, 0,
            DEFAULT_CHARSET as _, OUT_DEFAULT_PRECIS as _, CLIP_DEFAULT_PRECIS as _, CLEARTYPE_QUALITY as _,
            0, face.as_ptr(),
        );
        let old = SelectObject(dc, f);
        SetBkMode(dc, TRANSPARENT as _);
        SetTextColor(dc, rgb(244, 244, 246));
        let mut r = to_rect(rect);
        let text: Vec<u16> = label.encode_utf16().collect();
        DrawTextW(dc, text.as_ptr(), text.len() as i32, &mut r, DT_CENTER | DT_VCENTER | DT_SINGLELINE);
        SelectObject(dc, old);
        DeleteObject(f);
    }

    /// 對已前處理的 BGRA 影像執行一次 `Windows.Media.Ocr` 辨識。
    fn run_engine(engine: &OcrEngine, bgra: &[u8], w: u32, h: u32) -> Result<String, String> {
        let buf = CryptographicBuffer::CreateFromByteArray(bgra)
            .map_err(|e| format!("無法準備辨識影像:{e}"))?;
        let bitmap = SoftwareBitmap::CreateCopyWithAlphaFromBuffer(
            &buf,
            BitmapPixelFormat::Bgra8,
            w as i32,
            h as i32,
            BitmapAlphaMode::Premultiplied,
        )
        .map_err(|e| format!("無法建立辨識影像:{e}"))?;

        let result = engine
            .RecognizeAsync(&bitmap)
            .map_err(|e| format!("文字辨識啟動失敗:{e}"))?
            .get()
            .map_err(|e| format!("文字辨識失敗:{e}"))?;

        let lines_view = result.Lines().map_err(|e| format!("讀取辨識結果失敗:{e}"))?;
        let mut lines: Vec<Vec<String>> = Vec::new();
        for line in lines_view {
            let mut words = Vec::new();
            if let Ok(ws) = line.Words() {
                for word in ws {
                    if let Ok(t) = word.Text() {
                        words.push(t.to_string());
                    }
                }
            }
            if !words.is_empty() {
                lines.push(words);
            }
        }
        Ok(ocrlogic::join_lines(&lines))
    }

    /// 呼叫 Windows 10/11 內建的 `Windows.Media.Ocr` 辨識 BGRA 圖片。
    /// 會先依尺寸放大 2~3 倍、去 ClearType 彩邊、溫和拉開低對比、四周補邊;
    /// 深色底會自動反相成白底黑字;若首次辨識為空,再嘗試反相版本一次。
    fn recognize_bgra(bgra: Vec<u8>, w: u32, h: u32) -> Result<String, String> {
        // 獨立工作執行緒需先初始化 WinRT 執行環境
        let init = unsafe { RoInitialize(RO_INIT_MULTITHREADED) };
        struct RoGuard(bool);
        impl Drop for RoGuard {
            fn drop(&mut self) {
                if self.0 {
                    unsafe { RoUninitialize() };
                }
            }
        }
        let _guard = RoGuard(init.is_ok());

        let engine = OcrEngine::TryCreateFromUserProfileLanguages()
            .or_else(|_| {
                let langs = OcrEngine::AvailableRecognizerLanguages()?;
                let first = langs.GetAt(0)?;
                OcrEngine::TryCreateFromLanguage(&first)
            })
            .map_err(|_| "找不到 Windows 文字辨識語言包,請在 Windows 設定 → 時間與語言 → 語言確認已安裝語言套件".to_string())?;

        let max_dim = OcrEngine::MaxImageDimension().unwrap_or(2600).max(1);
        let dark = ocrlogic::is_dark_bg(&bgra, w, h);

        let (prep, fw, fh) = ocrlogic::prepare_bgra(&bgra, w, h, max_dim, dark)
            .ok_or_else(|| "無法處理圖片資料".to_string())?;
        let first = run_engine(&engine, &prep, fw, fh)?;
        if !first.trim().is_empty() {
            return Ok(first);
        }

        // 若框到「淺色外框包著深色按鈕」(或反之)導致首輪判錯深淺,反相重試一次
        if let Some((alt, aw, ah)) = ocrlogic::prepare_bgra(&bgra, w, h, max_dim, !dark) {
            if let Ok(second) = run_engine(&engine, &alt, aw, ah) {
                if !second.trim().is_empty() {
                    return Ok(second);
                }
            }
        }
        Ok(first)
    }
}
