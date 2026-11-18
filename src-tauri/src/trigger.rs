//! 與平台無關的「停留觸發」狀態機,方便單元測試。

use std::time::{Duration, Instant};

#[derive(Debug)]
pub struct DwellTrigger {
    dwell: Duration,
    entered_at: Option<Instant>,
    fired: bool,
}

impl DwellTrigger {
    pub fn new(dwell: Duration) -> Self {
        Self { dwell, entered_at: None, fired: false }
    }

    pub fn set_dwell(&mut self, dwell: Duration) {
        self.dwell = dwell;
    }

    /// 每次輪詢呼叫。只有在「連續停留滿 dwell」的那一次回傳 true;
    /// 觸發後必須先離開熱區才會重新武裝,避免重複觸發。
    pub fn update(&mut self, in_corner: bool, now: Instant) -> bool {
        if !in_corner {
            self.entered_at = None;
            self.fired = false;
            return false;
        }
        let start = *self.entered_at.get_or_insert(now);
        if !self.fired && now.duration_since(start) >= self.dwell {
            self.fired = true;
            return true;
        }
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ms(base: Instant, n: u64) -> Instant {
        base + Duration::from_millis(n)
    }

    #[test]
    fn fires_after_dwell() {
        let t0 = Instant::now();
        let mut t = DwellTrigger::new(Duration::from_millis(250));
        assert!(!t.update(true, ms(t0, 0)));
        assert!(!t.update(true, ms(t0, 200)));
        assert!(t.update(true, ms(t0, 260)));
    }

    #[test]
    fn fires_only_once_until_left() {
        let t0 = Instant::now();
        let mut t = DwellTrigger::new(Duration::from_millis(100));
        t.update(true, ms(t0, 0));
        assert!(t.update(true, ms(t0, 120)));
        assert!(!t.update(true, ms(t0, 400)));
        t.update(false, ms(t0, 500));
        t.update(true, ms(t0, 600));
        assert!(t.update(true, ms(t0, 720)));
    }

    #[test]
    fn leaving_resets_timer() {
        let t0 = Instant::now();
        let mut t = DwellTrigger::new(Duration::from_millis(250));
        t.update(true, ms(t0, 0));
        t.update(false, ms(t0, 200));
        assert!(!t.update(true, ms(t0, 300)));
        assert!(!t.update(true, ms(t0, 500)));
        assert!(t.update(true, ms(t0, 560)));
    }
}
