//! 簡報色票庫:持久化常用色票組(例如公司主色、客戶品牌色),存到 data/palettes.json。

use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};

use crate::paths;

pub const EVENT_CHANGED: &str = "palettes-changed";
pub const MAX_PALETTES: usize = 20;
pub const MAX_SWATCHES_PER_PALETTE: usize = 16;
pub const MAX_PALETTE_NAME_CHARS: usize = 40;
pub const MAX_SWATCH_NAME_CHARS: usize = 24;

/// 單一色票的磁碟儲存格式
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SwatchRecord {
    pub(crate) hex: String,
    #[serde(default)]
    pub(crate) name: String,
}

/// 單一色票組的磁碟儲存格式(供 palettes.json 與單檔備份共用)
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PaletteRecord {
    pub(crate) name: String,
    #[serde(default)]
    pub(crate) colors: Vec<SwatchRecord>,
}

#[derive(Debug, Clone)]
struct Palette {
    id: u64,
    name: String,
    colors: Vec<SwatchRecord>,
}

/// 回傳給前端的單一色票(含預先解析好的 RGB)
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SwatchView {
    pub hex: String,
    pub name: String,
    pub r: u8,
    pub g: u8,
    pub b: u8,
}

/// 回傳給前端的色票組
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PaletteView {
    pub id: u64,
    pub name: String,
    pub colors: Vec<SwatchView>,
}

pub struct PaletteStore {
    items: Mutex<Vec<Palette>>,
    next_id: AtomicU64,
}

pub type SharedPalettes = Arc<PaletteStore>;

fn file() -> PathBuf {
    paths::data_dir().join("palettes.json")
}

/// 正規化 HEX 色碼:接受 `#1d4ed8`、`1D4ED8`、`#369`、`369`,回傳大寫 `#RRGGBB`
pub fn normalize_hex(input: &str) -> Result<String, String> {
    let raw = input.trim().strip_prefix('#').unwrap_or(input.trim());
    if !raw.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("色碼格式錯誤,請輸入例如 #1D4ED8 或 #369".into());
    }
    match raw.len() {
        6 => Ok(format!("#{}", raw.to_ascii_uppercase())),
        3 => {
            let b = raw.as_bytes();
            let expanded = [b[0], b[0], b[1], b[1], b[2], b[2]];
            let s = std::str::from_utf8(&expanded).unwrap().to_ascii_uppercase();
            Ok(format!("#{s}"))
        }
        _ => Err("色碼格式錯誤,請輸入 6 碼或 3 碼色碼(例如 #1D4ED8)".into()),
    }
}

/// 將已正規化的 `#RRGGBB` 解析為 `(r, g, b)`
pub fn parse_hex_rgb(hex: &str) -> Option<(u8, u8, u8)> {
    let s = hex.strip_prefix('#')?;
    if s.len() != 6 {
        return None;
    }
    let r = u8::from_str_radix(&s[0..2], 16).ok()?;
    let g = u8::from_str_radix(&s[2..4], 16).ok()?;
    let b = u8::from_str_radix(&s[4..6], 16).ok()?;
    Some((r, g, b))
}

/// 清理名稱:壓縮多餘空白與換行、截斷至指定字元數
pub fn clean_label(input: &str, max_chars: usize) -> String {
    let collapsed = input.split_whitespace().collect::<Vec<_>>().join(" ");
    collapsed.chars().take(max_chars).collect()
}

pub fn clean_palette_name(input: &str) -> Result<String, String> {
    let cleaned = clean_label(input, MAX_PALETTE_NAME_CHARS);
    if cleaned.is_empty() {
        return Err("請輸入色票組名稱".into());
    }
    Ok(cleaned)
}

/// 驗證並整理從磁碟或備份檔讀入的色票組(過濾無效色碼、去除重複群組與重複色碼並套用數量上限)
pub(crate) fn sanitize_records(records: Vec<PaletteRecord>) -> Vec<PaletteRecord> {
    let mut out: Vec<PaletteRecord> = Vec::new();
    for rec in records {
        if out.len() >= MAX_PALETTES {
            break;
        }
        let Ok(name) = clean_palette_name(&rec.name) else { continue };
        if out.iter().any(|p| p.name.eq_ignore_ascii_case(&name)) {
            continue;
        }
        let mut colors: Vec<SwatchRecord> = Vec::new();
        for sw in rec.colors {
            if colors.len() >= MAX_SWATCHES_PER_PALETTE {
                break;
            }
            let Ok(hex) = normalize_hex(&sw.hex) else { continue };
            if colors.iter().any(|c| c.hex == hex) {
                continue;
            }
            colors.push(SwatchRecord { hex, name: clean_label(&sw.name, MAX_SWATCH_NAME_CHARS) });
        }
        out.push(PaletteRecord { name, colors });
    }
    out
}

fn to_view(p: &Palette) -> PaletteView {
    let colors = p
        .colors
        .iter()
        .filter_map(|c| {
            let (r, g, b) = parse_hex_rgb(&c.hex)?;
            Some(SwatchView { hex: c.hex.clone(), name: c.name.clone(), r, g, b })
        })
        .collect();
    PaletteView { id: p.id, name: p.name.clone(), colors }
}

impl PaletteStore {
    pub fn load() -> SharedPalettes {
        let store = Arc::new(Self { items: Mutex::new(Vec::new()), next_id: AtomicU64::new(1) });
        let path = file();
        if let Ok(text) = fs::read_to_string(&path) {
            match serde_json::from_str::<Vec<PaletteRecord>>(&text) {
                Ok(records) => {
                    let mut items = store.items.lock().unwrap();
                    for r in sanitize_records(records) {
                        let id = store.next_id.fetch_add(1, Ordering::Relaxed);
                        items.push(Palette { id, name: r.name, colors: r.colors });
                    }
                }
                Err(_) => {
                    let _ = fs::rename(&path, path.with_extension("json.bad"));
                }
            }
        }
        store
    }

    fn save(&self) -> Result<(), String> {
        let records = self.export_records();
        let path = file();
        let tmp = path.with_extension("json.tmp");
        let text = serde_json::to_string_pretty(&records).map_err(|e| e.to_string())?;
        fs::write(&tmp, text).map_err(|e| format!("無法儲存色票庫:{e}"))?;
        fs::rename(&tmp, &path).map_err(|e| format!("無法儲存色票庫:{e}"))
    }

    pub(crate) fn export_records(&self) -> Vec<PaletteRecord> {
        self.items
            .lock()
            .unwrap()
            .iter()
            .map(|p| PaletteRecord { name: p.name.clone(), colors: p.colors.clone() })
            .collect()
    }

    pub(crate) fn replace_all(&self, records: Vec<PaletteRecord>) -> Result<usize, String> {
        let count = {
            let mut items = self.items.lock().unwrap();
            items.clear();
            for r in sanitize_records(records) {
                let id = self.next_id.fetch_add(1, Ordering::Relaxed);
                items.push(Palette { id, name: r.name, colors: r.colors });
            }
            items.len()
        };
        self.save()?;
        Ok(count)
    }
}

fn changed(app: &AppHandle, store: &PaletteStore) -> Result<(), String> {
    let _ = app.emit(EVENT_CHANGED, ());
    store.save()
}

#[tauri::command]
pub fn list_palettes(store: State<'_, SharedPalettes>) -> Vec<PaletteView> {
    store.items.lock().unwrap().iter().map(to_view).collect()
}

#[tauri::command]
pub fn create_palette(app: AppHandle, store: State<'_, SharedPalettes>, name: String) -> Result<PaletteView, String> {
    let name = clean_palette_name(&name)?;
    let view = {
        let mut items = store.items.lock().unwrap();
        if items.len() >= MAX_PALETTES {
            return Err(format!("色票組最多 {MAX_PALETTES} 組"));
        }
        if items.iter().any(|p| p.name.eq_ignore_ascii_case(&name)) {
            return Err("已有同名的色票組".into());
        }
        let palette = Palette { id: store.next_id.fetch_add(1, Ordering::Relaxed), name, colors: Vec::new() };
        let v = to_view(&palette);
        items.push(palette);
        v
    };
    changed(&app, &store)?;
    Ok(view)
}

#[tauri::command]
pub fn rename_palette(app: AppHandle, store: State<'_, SharedPalettes>, id: u64, name: String) -> Result<(), String> {
    let name = clean_palette_name(&name)?;
    {
        let mut items = store.items.lock().unwrap();
        if items.iter().any(|p| p.id != id && p.name.eq_ignore_ascii_case(&name)) {
            return Err("已有同名的色票組".into());
        }
        let p = items.iter_mut().find(|p| p.id == id).ok_or("找不到這個色票組")?;
        p.name = name;
    }
    changed(&app, &store)
}

#[tauri::command]
pub fn delete_palette(app: AppHandle, store: State<'_, SharedPalettes>, id: u64) -> Result<(), String> {
    store.items.lock().unwrap().retain(|p| p.id != id);
    changed(&app, &store)
}

#[tauri::command]
pub fn add_palette_color(
    app: AppHandle,
    store: State<'_, SharedPalettes>,
    palette_id: u64,
    hex: String,
    name: String,
) -> Result<PaletteView, String> {
    let hex = normalize_hex(&hex)?;
    let name = clean_label(&name, MAX_SWATCH_NAME_CHARS);
    let view = {
        let mut items = store.items.lock().unwrap();
        let p = items.iter_mut().find(|p| p.id == palette_id).ok_or("找不到這個色票組")?;
        if p.colors.iter().any(|c| c.hex == hex) {
            return Err("這個色票組已經有這個顏色了".into());
        }
        if p.colors.len() >= MAX_SWATCHES_PER_PALETTE {
            return Err(format!("每組最多 {MAX_SWATCHES_PER_PALETTE} 個色票"));
        }
        p.colors.push(SwatchRecord { hex, name });
        to_view(p)
    };
    changed(&app, &store)?;
    Ok(view)
}

#[tauri::command]
pub fn remove_palette_color(
    app: AppHandle,
    store: State<'_, SharedPalettes>,
    palette_id: u64,
    hex: String,
) -> Result<(), String> {
    let hex = normalize_hex(&hex)?;
    {
        let mut items = store.items.lock().unwrap();
        let p = items.iter_mut().find(|p| p.id == palette_id).ok_or("找不到這個色票組")?;
        p.colors.retain(|c| c.hex != hex);
    }
    changed(&app, &store)
}

#[tauri::command]
pub fn update_palette_color_name(
    app: AppHandle,
    store: State<'_, SharedPalettes>,
    palette_id: u64,
    hex: String,
    name: String,
) -> Result<(), String> {
    let hex = normalize_hex(&hex)?;
    let name = clean_label(&name, MAX_SWATCH_NAME_CHARS);
    {
        let mut items = store.items.lock().unwrap();
        let p = items.iter_mut().find(|p| p.id == palette_id).ok_or("找不到這個色票組")?;
        let sw = p.colors.iter_mut().find(|c| c.hex == hex).ok_or("找不到這個色票")?;
        sw.name = name;
    }
    changed(&app, &store)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_hex_handles_6_and_3_digits() {
        assert_eq!(normalize_hex("#1d4ed8").unwrap(), "#1D4ED8");
        assert_eq!(normalize_hex("  4cc2ff ").unwrap(), "#4CC2FF");
        assert_eq!(normalize_hex("#369").unwrap(), "#336699");
        assert_eq!(normalize_hex("f0a").unwrap(), "#FF00AA");
        assert!(normalize_hex("").is_err());
        assert!(normalize_hex("#12345").is_err());
        assert!(normalize_hex("#GGGGGG").is_err());
    }

    #[test]
    fn parse_hex_rgb_extracts_channels() {
        assert_eq!(parse_hex_rgb("#4CC2FF"), Some((76, 194, 255)));
        assert_eq!(parse_hex_rgb("#000000"), Some((0, 0, 0)));
        assert_eq!(parse_hex_rgb("4CC2FF"), None);
    }

    #[test]
    fn clean_labels_collapse_whitespace_and_truncate_unicode() {
        assert_eq!(clean_palette_name("  公司\n  品牌色  ").unwrap(), "公司 品牌色");
        assert!(clean_palette_name("   ").is_err());
        let long = "色".repeat(50);
        assert_eq!(clean_label(&long, MAX_SWATCH_NAME_CHARS).chars().count(), MAX_SWATCH_NAME_CHARS);
    }

    #[test]
    fn sanitize_records_dedupes_and_filters_invalid() {
        let records = vec![
            PaletteRecord {
                name: "公司主色".into(),
                colors: vec![
                    SwatchRecord { hex: "1d4ed8".into(), name: "主藍".into() },
                    SwatchRecord { hex: "#1D4ED8".into(), name: "重複".into() },
                    SwatchRecord { hex: "not-a-color".into(), name: "無效".into() },
                    SwatchRecord { hex: "#f60".into(), name: "強調橘".into() },
                ],
            },
            PaletteRecord { name: "  公司主色 ".into(), colors: vec![] }, // 重複組名
            PaletteRecord { name: "   ".into(), colors: vec![] },         // 空白組名
        ];
        let clean = sanitize_records(records);
        assert_eq!(clean.len(), 1);
        assert_eq!(clean[0].name, "公司主色");
        assert_eq!(clean[0].colors.len(), 2);
        assert_eq!(clean[0].colors[0], SwatchRecord { hex: "#1D4ED8".into(), name: "主藍".into() });
        assert_eq!(clean[0].colors[1], SwatchRecord { hex: "#FF6600".into(), name: "強調橘".into() });
    }
}
