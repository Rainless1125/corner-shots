import { test } from "node:test";
import assert from "node:assert/strict";
import { hasPinVars, expandPinVars } from "../../src/lib/pinVars.ts";

test("釘選動態變數:偵測與展開所有支援的佔位符,保留未知語法", () => {
  const now = new Date(2026, 3, 7, 9, 5); // 2026-04-07 09:05 (週二)
  assert.equal(hasPinVars("日報 {{date}}"), true);
  assert.equal(hasPinVars("純文字 {{unknown}}"), false);
  assert.equal(
    expandPinVars("{{date}} ({{weekday}}) {{time}} / {{datetime}} / {{date8}}_log {{unknown}}", now),
    "2026-04-07 (週二) 09:05 / 2026-04-07 09:05 / 20260407_log {{unknown}}",
  );
  assert.equal(expandPinVars("{{date}}~{{date}}", now), "2026-04-07~2026-04-07");
  assert.equal(expandPinVars("沒有變數", now), "沒有變數");
});
