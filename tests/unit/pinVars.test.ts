import { test } from "node:test";
import assert from "node:assert/strict";
import { hasPinVars, expandPinVars, unsetCustomVars } from "../../src/lib/pinVars.ts";

test("釘選動態變數:偵測與展開時間與個人自訂變數,不二次展開並保留未知語法", () => {
  const now = new Date(2026, 3, 7, 9, 5); // 2026-04-07 09:05 (週二)
  const vars = {
    myName: "王小明",
    myPhone: "0912-345-678",
    myEmail: "ming@example.com",
    myAddress: "台北市信義區 1 號",
    customText01: "統編 12345678",
    customText02: "{{MyPhone}}", // 不應二次展開
    customText03: "",
  };
  assert.equal(hasPinVars("日報 {{date}}"), true);
  assert.equal(hasPinVars("聯絡人 {{MyName}}"), true);
  assert.equal(hasPinVars("{{CustomText_03}}"), true);
  assert.equal(hasPinVars("純文字 {{unknown}}"), false);
  assert.equal(
    expandPinVars("{{date}} ({{weekday}}) {{time}} / {{datetime}} / {{date8}}_log {{unknown}}", vars, now),
    "2026-04-07 (週二) 09:05 / 2026-04-07 09:05 / 20260407_log {{unknown}}",
  );
  assert.equal(
    expandPinVars("{{MyName}} / {{MyPhone}} / {{MyEmail}} / {{MyAddress}} / {{CustomText_01}} / {{CustomText_02}} / [{{CustomText_03}}]", vars, now),
    "王小明 / 0912-345-678 / ming@example.com / 台北市信義區 1 號 / 統編 12345678 / {{MyPhone}} / []",
  );
  assert.deepEqual(unsetCustomVars("{{MyName}} {{CustomText_03}}", vars), ["{{CustomText_03}}"]);
  assert.equal(expandPinVars("沒有變數", vars, now), "沒有變數");
});
