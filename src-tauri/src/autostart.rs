//! 開機自啟動:HKCU\Software\Microsoft\Windows\CurrentVersion\Run。
//! 預設關閉;關閉時會刪除登錄檔項目,不留殘值。

use crate::rules::run_value;

#[cfg(windows)]
mod imp {
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::Registry::*;

    const SUBKEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
    const VALUE: &str = "corner-shots";

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn open(access: REG_SAM_FLAGS) -> Option<HKEY> {
        let mut key: HKEY = std::ptr::null_mut();
        let rc = unsafe { RegOpenKeyExW(HKEY_CURRENT_USER, wide(SUBKEY).as_ptr(), 0, access, &mut key) };
        (rc == ERROR_SUCCESS).then_some(key)
    }

    pub fn read() -> Option<String> {
        let key = open(KEY_QUERY_VALUE)?;
        let name = wide(VALUE);
        let mut len: u32 = 0;
        let mut ty: u32 = 0;
        let out = unsafe {
            if RegQueryValueExW(key, name.as_ptr(), std::ptr::null(), &mut ty, std::ptr::null_mut(), &mut len)
                != ERROR_SUCCESS
            {
                None
            } else {
                let mut buf = vec![0u16; (len as usize + 1) / 2];
                let rc = RegQueryValueExW(
                    key, name.as_ptr(), std::ptr::null(), &mut ty, buf.as_mut_ptr() as *mut u8, &mut len,
                );
                (rc == ERROR_SUCCESS).then(|| {
                    let n = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
                    String::from_utf16_lossy(&buf[..n])
                })
            }
        };
        unsafe { RegCloseKey(key) };
        out
    }

    pub fn write(value: &str) -> Result<(), String> {
        let key = open(KEY_SET_VALUE).ok_or("無法開啟登錄檔")?;
        let data = wide(value);
        let rc = unsafe {
            RegSetValueExW(key, wide(VALUE).as_ptr(), 0, REG_SZ, data.as_ptr() as *const u8, (data.len() * 2) as u32)
        };
        unsafe { RegCloseKey(key) };
        if rc == ERROR_SUCCESS { Ok(()) } else { Err(format!("寫入登錄檔失敗({rc})")) }
    }

    pub fn delete() -> Result<(), String> {
        let Some(key) = open(KEY_SET_VALUE) else { return Ok(()) };
        let rc = unsafe { RegDeleteValueW(key, wide(VALUE).as_ptr()) };
        unsafe { RegCloseKey(key) };
        // 項目本來就不存在也算成功
        if rc == ERROR_SUCCESS || rc == 2 { Ok(()) } else { Err(format!("刪除登錄檔項目失敗({rc})")) }
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn read() -> Option<String> { None }
    pub fn write(_: &str) -> Result<(), String> { Err("目前平台不支援開機自啟動".into()) }
    pub fn delete() -> Result<(), String> { Ok(()) }
}

fn current_exe_value() -> Result<String, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    Ok(run_value(&exe.to_string_lossy()))
}

pub fn is_enabled() -> bool {
    imp::read().is_some()
}

pub fn set_enabled(enabled: bool) -> Result<(), String> {
    if enabled { imp::write(&current_exe_value()?) } else { imp::delete() }
}

/// 免安裝的 exe 可能被搬動:啟動時若已啟用但路徑過期,更新成目前路徑。
pub fn refresh_path() {
    if let (Some(old), Ok(now)) = (imp::read(), current_exe_value()) {
        if old != now {
            let _ = imp::write(&now);
        }
    }
}
