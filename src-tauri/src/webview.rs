//! 啟動前偵測 WebView2 執行階段。Win11 內建;Win10 可能缺少,缺少時提示使用者安裝。

#[cfg(windows)]
pub fn ensure_installed() -> bool {
    if is_installed() {
        return true;
    }
    prompt_install();
    false
}

#[cfg(not(windows))]
pub fn ensure_installed() -> bool {
    true
}

#[cfg(windows)]
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// 依微軟文件,以登錄檔的 pv(版本)判斷:機器層級與使用者層級擇一存在且不為 0.0.0.0 即可。
#[cfg(windows)]
fn is_installed() -> bool {
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::Registry::*;

    const CLIENT: &str = "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
    let machine = format!("SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\{CLIENT}");
    let user = format!("Software\\Microsoft\\EdgeUpdate\\Clients\\{CLIENT}");

    [(HKEY_LOCAL_MACHINE, machine), (HKEY_CURRENT_USER, user)].into_iter().any(|(root, sub)| unsafe {
        let mut key: HKEY = std::ptr::null_mut();
        if RegOpenKeyExW(root, wide(&sub).as_ptr(), 0, KEY_QUERY_VALUE, &mut key) != ERROR_SUCCESS {
            return false;
        }
        let mut buf = [0u16; 64];
        let mut len = (buf.len() * 2) as u32;
        let mut ty = 0u32;
        let rc = RegQueryValueExW(
            key, wide("pv").as_ptr(), std::ptr::null(), &mut ty, buf.as_mut_ptr() as *mut u8, &mut len,
        );
        RegCloseKey(key);
        if rc != ERROR_SUCCESS {
            return false;
        }
        let n = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        let v = String::from_utf16_lossy(&buf[..n]);
        !v.is_empty() && v != "0.0.0.0"
    })
}

#[cfg(windows)]
fn prompt_install() {
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::{IDYES, MB_ICONWARNING, MB_YESNO, MessageBoxW, SW_SHOWNORMAL};

    // 微軟提供的 Evergreen 安裝程式(Bootstrapper)連結
    const DOWNLOAD: &str = "https://go.microsoft.com/fwlink/p/?LinkId=2124703";
    let text = wide(
        "corner-shots 需要 Microsoft Edge WebView2 執行階段才能顯示介面。\n\
         Windows 11 已內建,Windows 10 需要另外安裝。\n\n\
         是否現在開啟下載頁面?安裝完成後請重新執行 corner-shots。",
    );
    let title = wide("corner-shots");
    unsafe {
        if MessageBoxW(std::ptr::null_mut(), text.as_ptr(), title.as_ptr(), MB_YESNO | MB_ICONWARNING) == IDYES {
            ShellExecuteW(
                std::ptr::null_mut(), wide("open").as_ptr(), wide(DOWNLOAD).as_ptr(),
                std::ptr::null(), std::ptr::null(), SW_SHOWNORMAL,
            );
        }
    }
}
