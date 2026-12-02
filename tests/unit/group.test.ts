import { test } from "node:test";
import assert from "node:assert/strict";
import { groupByDay } from "../../src/lib/group.ts";

test("依日期分組:今天、昨天、同年日期、跨年日期", () => {
  const now = new Date(2026, 10, 18, 15, 0);
  const t = (y: number, m: number, d: number, h = 12) => ({ modifiedMs: new Date(y, m, d, h).getTime() });
  const groups = groupByDay([t(2026, 10, 18, 14), t(2026, 10, 18, 9), t(2026, 10, 17, 23), t(2026, 10, 3), t(2025, 11, 25)], now);
  assert.deepEqual(
    groups.map((g) => `${g.label}:${g.items.length}`),
    ["今天:2", "昨天:1", "11月3日(週二):1", "2025年12月25日(週四):1"],
  );
});
