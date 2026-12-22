//! 「療癒貓咪」純邏輯模組（零 Tauri / Win32 相依，方便單元測試）。
//!
//! 規則：
//! - 開著軟體每累積滿 30 分鐘（1800 秒）自動獲得 1 個罐頭與 +25 經驗值
//! - 互動（摸摸頭／逗貓棒／餵罐頭）會提升心情、飽食度與經驗值
//! - 所有數值直接存於 `data/cat.json`，啟動或重新讀取時容錯並自動套用手動修改的數值（包含直接改高經驗值升級）
//! - 純療癒陪伴，不設死亡或懲罰機制。

use serde::{Deserialize, Serialize};

/// 每累積 30 分鐘（1800 秒）發放一次陪伴獎勵
pub const REWARD_INTERVAL_SECS: u64 = 30 * 60;
pub const REWARD_CANS: u32 = 1;
pub const REWARD_EXP: u64 = 25;
pub const INITIAL_CANS: u32 = 3;

pub const PET_EXP: u64 = 5;
pub const PET_MOOD: i32 = 8;

pub const PLAY_EXP: u64 = 12;
pub const PLAY_MOOD: i32 = 16;
pub const PLAY_HUNGER_COST: i32 = 4;

pub const FEED_EXP: u64 = 40;
pub const FEED_MOOD: i32 = 15;
pub const FEED_HUNGER: i32 = 35;

pub const MAX_NAME_CHARS: usize = 16;
pub const DEFAULT_NAME: &str = "橘子";
pub const DEFAULT_COAT: &str = "orange";
pub const DEFAULT_ACCESSORY: &str = "none";

pub const VALID_COATS: &[&str] = &["orange", "calico", "tuxedo", "tabby", "white", "black"];
pub const VALID_ACCESSORIES: &[&str] = &["none", "bell", "bow", "scarf", "glasses", "crown"];

/// 存在 `data/cat.json` 的貓咪資料（結構精簡、方便玩家檢視或手動修改）
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CatRecord {
    pub name: String,
    pub coat: String,
    pub accessory: String,
    pub level: u32,
    pub exp: u64,
    pub cans: u32,
    pub mood: u8,
    pub hunger: u8,
    pub total_minutes: u64,
    pub progress_seconds: u64,
    pub total_pets: u64,
    pub total_feeds: u64,
    pub total_plays: u64,
    pub adopted_at: u64,
}

impl Default for CatRecord {
    fn default() -> Self {
        Self {
            name: DEFAULT_NAME.into(),
            coat: DEFAULT_COAT.into(),
            accessory: DEFAULT_ACCESSORY.into(),
            level: 1,
            exp: 0,
            cans: INITIAL_CANS,
            mood: 85,
            hunger: 80,
            total_minutes: 0,
            progress_seconds: 0,
            total_pets: 0,
            total_feeds: 0,
            total_plays: 0,
            adopted_at: 0,
        }
    }
}

/// 累積執行時間推進後的發獎結果
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct UptimeReward {
    pub chunks: u64,
    pub cans_gained: u32,
    pub exp_gained: u64,
    pub leveled_up: u32,
}

/// 單次互動的回傳摘要
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct ActionOutcome {
    pub exp_gained: u64,
    pub leveled_up: u32,
}

/// 升到下一級所需的經驗值（溫和遞增：Lv.1→2 要 60，之後每級 +35）
pub fn exp_to_next(level: u32) -> u64 {
    let lv = level.max(1) as u64;
    60 + (lv - 1) * 35
}

/// 各配件的解鎖等級
pub fn accessory_unlock_level(acc: &str) -> u32 {
    match acc {
        "none" | "bell" => 1,
        "bow" => 2,
        "scarf" => 4,
        "glasses" => 6,
        "crown" => 10,
        _ => 1,
    }
}

pub fn clean_name(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("請幫貓咪取個名字".into());
    }
    let clean: String = trimmed
        .chars()
        .filter(|c| !c.is_control())
        .take(MAX_NAME_CHARS)
        .collect();
    let final_name = clean.trim().to_string();
    if final_name.is_empty() {
        return Err("請幫貓咪取個名字".into());
    }
    Ok(final_name)
}

pub fn normalize_coat(raw: &str) -> String {
    let lower = raw.trim().to_ascii_lowercase();
    if VALID_COATS.contains(&lower.as_str()) {
        lower
    } else {
        DEFAULT_COAT.into()
    }
}

pub fn normalize_accessory(raw: &str, level: u32) -> String {
    let lower = raw.trim().to_ascii_lowercase();
    if VALID_ACCESSORIES.contains(&lower.as_str()) && level >= accessory_unlock_level(&lower) {
        lower
    } else {
        DEFAULT_ACCESSORY.into()
    }
}

/// 加減數值；`floor` 只擋住往下掉，本來就低於下限時不會反而被拉高。
fn clamp_stat(cur: u8, delta: i32, floor: u8) -> u8 {
    let floor = floor.min(cur) as i32;
    (cur as i32 + delta).clamp(floor, 100) as u8
}

/// 增加經驗值並自動處理連續升級，回傳此次升了幾級。
pub fn apply_exp(rec: &mut CatRecord, gained: u64) -> u32 {
    if rec.level == 0 {
        rec.level = 1;
    }
    rec.exp = rec.exp.saturating_add(gained);
    let mut leveled = 0u32;
    while rec.level < 999 {
        let need = exp_to_next(rec.level);
        if rec.exp < need {
            break;
        }
        rec.exp -= need;
        rec.level += 1;
        leveled += 1;
    }
    leveled
}

/// 載入 JSON 時整理欄位（寬容保留玩家手動編輯的等級、經驗、罐頭與數值）。
pub fn sanitize_record(mut rec: CatRecord, fallback_adopted_at: u64) -> CatRecord {
    rec.name = clean_name(&rec.name).unwrap_or_else(|_| DEFAULT_NAME.into());
    rec.coat = normalize_coat(&rec.coat);
    if rec.level == 0 {
        rec.level = 1;
    }
    if rec.level > 999 {
        rec.level = 999;
    }
    // 若玩家直接在 JSON 裡改大 exp，啟動時一併幫他順利結算升級
    apply_exp(&mut rec, 0);
    rec.accessory = normalize_accessory(&rec.accessory, rec.level);
    rec.mood = rec.mood.min(100);
    rec.hunger = rec.hunger.min(100);
    if rec.progress_seconds >= REWARD_INTERVAL_SECS {
        // 若 JSON 被手動調整 progressSeconds，結算應得獎勵
        let extra = rec.progress_seconds;
        rec.progress_seconds = 0;
        advance_uptime(&mut rec, extra);
    }
    if rec.adopted_at == 0 {
        rec.adopted_at = fallback_adopted_at;
    }
    rec
}

/// 距離下一次 30 分鐘自動領獎還剩幾秒（1..=1800）。
pub fn next_reward_secs(rec: &CatRecord) -> u64 {
    let rem = rec.progress_seconds % REWARD_INTERVAL_SECS;
    REWARD_INTERVAL_SECS - rem
}

/// 推進軟體開著的累積秒數；每滿 30 分鐘自動發放 1 罐頭與 +25 經驗值。
pub fn advance_uptime(rec: &mut CatRecord, elapsed_secs: u64) -> UptimeReward {
    if elapsed_secs == 0 {
        return UptimeReward::default();
    }
    rec.progress_seconds = rec.progress_seconds.saturating_add(elapsed_secs);
    let chunks = rec.progress_seconds / REWARD_INTERVAL_SECS;
    rec.progress_seconds %= REWARD_INTERVAL_SECS;
    if chunks == 0 {
        return UptimeReward::default();
    }

    let cans_gained = (chunks as u32).saturating_mul(REWARD_CANS);
    let exp_gained = chunks.saturating_mul(REWARD_EXP);
    rec.total_minutes = rec.total_minutes.saturating_add(chunks.saturating_mul(30));
    rec.cans = rec.cans.saturating_add(cans_gained);
    let leveled_up = apply_exp(rec, exp_gained);

    // 隨時間溫和變餓一點點，但設有舒適底線（純療癒不懲罰）
    let hunger_drop = (chunks.min(20) as i32) * 5;
    let mood_drop = (chunks.min(20) as i32) * 2;
    rec.hunger = clamp_stat(rec.hunger, -hunger_drop, 25);
    rec.mood = clamp_stat(rec.mood, -mood_drop, 40);

    UptimeReward { chunks, cans_gained, exp_gained, leveled_up }
}

/// 點擊／摸摸頭互動（冷卻期間依然可互動增加心情與計數，僅經驗值依 grant_exp 發放）。
pub fn pet_cat(rec: &mut CatRecord, grant_exp: bool) -> ActionOutcome {
    rec.total_pets = rec.total_pets.saturating_add(1);
    rec.mood = clamp_stat(rec.mood, PET_MOOD, 0);
    if grant_exp {
        let leveled_up = apply_exp(rec, PET_EXP);
        ActionOutcome { exp_gained: PET_EXP, leveled_up }
    } else {
        ActionOutcome::default()
    }
}

/// 逗貓棒互動（消耗極少量體力，大幅提升心情並獲得經驗值）。
pub fn play_cat(rec: &mut CatRecord, grant_exp: bool) -> ActionOutcome {
    rec.total_plays = rec.total_plays.saturating_add(1);
    rec.mood = clamp_stat(rec.mood, PLAY_MOOD, 0);
    rec.hunger = clamp_stat(rec.hunger, -PLAY_HUNGER_COST, 15);
    if grant_exp {
        let leveled_up = apply_exp(rec, PLAY_EXP);
        ActionOutcome { exp_gained: PLAY_EXP, leveled_up }
    } else {
        ActionOutcome::default()
    }
}

/// 餵食 1 個罐頭：補飽食度、加心情並獲得大量經驗值。
pub fn feed_cat(rec: &mut CatRecord) -> Result<ActionOutcome, String> {
    if rec.cans == 0 {
        return Err("目前沒有罐頭了，開著程式每 30 分鐘會自動補 1 罐喔！".into());
    }
    rec.cans -= 1;
    rec.total_feeds = rec.total_feeds.saturating_add(1);
    rec.hunger = clamp_stat(rec.hunger, FEED_HUNGER, 0);
    rec.mood = clamp_stat(rec.mood, FEED_MOOD, 0);
    let leveled_up = apply_exp(rec, FEED_EXP);
    Ok(ActionOutcome { exp_gained: FEED_EXP, leveled_up })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uptime_rewards_can_and_exp_every_30_minutes() {
        let mut cat = CatRecord::default();
        assert_eq!(cat.cans, INITIAL_CANS);
        assert_eq!(next_reward_secs(&cat), REWARD_INTERVAL_SECS);

        // 未滿 30 分鐘只推進進度不發獎
        let r1 = advance_uptime(&mut cat, 1200);
        assert_eq!(r1.chunks, 0);
        assert_eq!(cat.cans, INITIAL_CANS);
        assert_eq!(next_reward_secs(&cat), 600);

        // 再經過 600 秒剛好滿 30 分鐘 → +1 罐頭, +25 EXP
        let r2 = advance_uptime(&mut cat, 600);
        assert_eq!(r2.chunks, 1);
        assert_eq!(r2.cans_gained, 1);
        assert_eq!(r2.exp_gained, 25);
        assert_eq!(cat.cans, INITIAL_CANS + 1);
        assert_eq!(cat.exp, 25);
        assert_eq!(cat.total_minutes, 30);
        assert_eq!(next_reward_secs(&cat), REWARD_INTERVAL_SECS);
    }

    #[test]
    fn feeding_consumes_can_grants_exp_and_levels_up() {
        let mut cat = CatRecord { cans: 2, level: 1, exp: 30, hunger: 50, mood: 70, ..Default::default() };
        let out = feed_cat(&mut cat).unwrap();
        assert_eq!(out.exp_gained, FEED_EXP);
        assert_eq!(out.leveled_up, 1);
        assert_eq!(cat.level, 2);
        assert_eq!(cat.exp, 10); // 30 + 40 - 60
        assert_eq!(cat.cans, 1);
        assert_eq!(cat.hunger, 85);
        assert_eq!(cat.mood, 85);

        // 吃光最後一罐後再餵應提示無罐頭
        feed_cat(&mut cat).unwrap();
        assert_eq!(cat.cans, 0);
        assert!(feed_cat(&mut cat).is_err());
    }

    #[test]
    fn pet_and_play_respect_exp_cooldown_flag_and_stat_bounds() {
        let mut cat = CatRecord { mood: 95, hunger: 16, ..Default::default() };
        let o1 = pet_cat(&mut cat, true);
        assert_eq!(o1.exp_gained, PET_EXP);
        assert_eq!(cat.mood, 100);
        assert_eq!(cat.total_pets, 1);

        let o2 = pet_cat(&mut cat, false);
        assert_eq!(o2.exp_gained, 0);
        assert_eq!(cat.total_pets, 2);

        let o3 = play_cat(&mut cat, true);
        assert_eq!(o3.exp_gained, PLAY_EXP);
        assert_eq!(cat.hunger, 15); // 飽食度下限保護
        assert_eq!(cat.total_plays, 1);
    }

    #[test]
    fn uptime_decay_never_raises_low_stats() {
        let mut cat = CatRecord { mood: 20, hunger: 15, ..Default::default() };
        advance_uptime(&mut cat, REWARD_INTERVAL_SECS);
        assert_eq!(cat.hunger, 15);
        assert_eq!(cat.mood, 20);

        let mut full = CatRecord { mood: 41, hunger: 27, ..Default::default() };
        advance_uptime(&mut full, REWARD_INTERVAL_SECS);
        assert_eq!(full.hunger, 25);
        assert_eq!(full.mood, 40);
    }

    #[test]
    fn sanitize_accepts_manual_json_edits_and_normalizes_invalid_fields() {
        let edited = CatRecord {
            name: "  奶油球  ".into(),
            coat: "CALICO".into(),
            accessory: "crown".into(),
            level: 1,
            exp: 200, // 玩家手動改大經驗：60 (Lv2) + 95 (Lv3) = 155，餘 45
            cans: 99,
            mood: 150,
            hunger: 120,
            ..Default::default()
        };
        let clean = sanitize_record(edited, 123456);
        assert_eq!(clean.name, "奶油球");
        assert_eq!(clean.coat, "calico");
        assert_eq!(clean.level, 3);
        assert_eq!(clean.exp, 45);
        assert_eq!(clean.cans, 99);
        assert_eq!(clean.mood, 100);
        assert_eq!(clean.hunger, 100);
        // Lv.3 尚未解鎖 Lv.10 皇冠，退回 none
        assert_eq!(clean.accessory, "none");
        assert_eq!(clean.adopted_at, 123456);
    }

    #[test]
    fn clean_name_rejects_blank_and_clamps_length() {
        assert!(clean_name("   ").is_err());
        assert_eq!(clean_name("小橘喵").unwrap(), "小橘喵");
        assert_eq!(clean_name("一二三四五六七八九十一二三四五六七八").unwrap().chars().count(), MAX_NAME_CHARS);
    }
}
