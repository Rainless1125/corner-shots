import { test, expect } from "./fixtures";

test("邊打邊算:顯示加千分位的結果;打到一半不顯示錯誤;真的錯才提示", async ({ app, page }) => {
  await app.open({ tab: "tools" });
  await app.show("button");
  await expect(page.locator(".search-row")).toHaveCount(0); // 工具分頁不需要搜尋列
  const input = page.getByLabel("算式", { exact: true });
  await input.fill("1200*1.05");
  await expect(page.locator(".calc-value")).toHaveText("= 1,260");
  await input.fill("200+5%");
  await expect(page.locator(".calc-value")).toHaveText("= 210");
  await input.fill("12+");
  await expect(page.locator(".calc-error")).toHaveCount(0);
  await expect(page.locator(".calc-value")).toHaveCount(0);
  await input.fill("1/0");
  await expect(page.locator(".calc-error")).toHaveText("不能除以 0");
});

test("Enter 複製結果(不含千分位)並記到歷史,同一個算式不重複", async ({ app, page }) => {
  await app.open({ tab: "tools" });
  await app.show("button");
  const input = page.getByLabel("算式", { exact: true });
  await input.fill("1200*1.05");
  await input.press("Enter");
  expect(await app.calls(/copy_text/)).toEqual(['copy_text {"text":"1260"}']);
  await expect(page.locator(".toast")).toHaveText("已複製 1,260");
  await input.fill("3500/4");
  await input.press("Enter");
  await input.fill("1200*1.05");
  await input.press("Enter");
  await expect(page.locator(".calc-expr")).toHaveText(["1200*1.05", "3500/4"]);
  await expect(page.locator(".calc-eq")).toHaveText(["= 1,260", "= 875"]);
});

test("歷史:點一下複製結果、↩ 放回算式、清除", async ({ app, page }) => {
  await app.open({ tab: "tools" });
  await app.show("button");
  const input = page.getByLabel("算式", { exact: true });
  for (const e of ["88+92+75", "(88+92+75)/3"]) { await input.fill(e); await input.press("Enter"); }
  await page.locator(".calc-row").nth(1).click();
  expect((await app.calls(/copy_text/)).at(-1)).toBe('copy_text {"text":"255"}');
  await page.getByRole("button", { name: "把 (88+92+75)/3 放回算式" }).click();
  await expect(input).toHaveValue("(88+92+75)/3");
  await expect(input).toBeFocused();
  await page.getByRole("button", { name: "清除" }).click();
  await expect(page.locator(".calc-row")).toHaveCount(0);
});

test("算式與歷史在切換分頁後仍保留(只放記憶體)", async ({ app, page }) => {
  await app.open({ tab: "tools" });
  await app.show("button");
  const input = page.getByLabel("算式", { exact: true });
  await input.fill("19*21");
  await input.press("Enter");
  await page.getByRole("tab", { name: "截圖" }).click();
  await page.getByRole("tab", { name: "工具" }).click();
  await expect(page.getByLabel("算式", { exact: true })).toHaveValue("19*21");
  await expect(page.locator(".calc-eq")).toHaveText(["= 399"]);
});

test("輸入中點其他分頁,會結束輸入狀態", async ({ app, page }) => {
  await app.open({ tab: "tools" });
  await app.show("leave");
  await page.getByLabel("算式", { exact: true }).fill("1+1");
  await page.getByRole("tab", { name: "便條" }).click();
  const focusCalls = await app.calls(/set_popup_focusable/);
  expect(focusCalls).toContain('set_popup_focusable {"focusable":true}');
  expect(focusCalls.at(-1)).toBe('set_popup_focusable {"focusable":false}');
});

test("Esc:先清空算式,空白時再按一次收起視窗", async ({ app, page }) => {
  await app.open({ tab: "tools" });
  await app.show("button");
  const input = page.getByLabel("算式", { exact: true });
  await input.fill("5*5");
  await input.press("Escape");
  await expect(input).toHaveValue("");
  expect(await app.calls(/hide_popup/)).toEqual([]);
  await input.press("Escape");
  expect(await app.calls(/hide_popup/)).toEqual(["hide_popup"]);
});
