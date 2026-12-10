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

test("工具小分頁:計算機 / 螢幕取色 / 螢幕取字,會記住上次選的", async ({ app, page }) => {
  await app.open({ tab: "tools" });
  await app.show("button");
  await expect(page.locator(".tool-tabs button")).toHaveText(["計算機", "螢幕取色", "螢幕取字"]);
  await expect(page.getByLabel("算式", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "螢幕取色" }).click();
  await expect(page.getByRole("button", { name: "從螢幕取色" })).toBeVisible();
  await page.getByRole("tab", { name: "螢幕取字" }).click();
  await expect(page.getByRole("button", { name: "框選螢幕取字" })).toBeVisible();
  await page.reload();
  await app.show("button");
  await expect(page.getByRole("tab", { name: "螢幕取字" })).toHaveAttribute("aria-selected", "true");
});

test("螢幕取色:取到的顏色列在最近,可分別複製 HEX 與 RGB,同色不重複", async ({ app, page }) => {
  await app.open({ tab: "tools" });
  await app.show("button");
  await page.getByRole("tab", { name: "螢幕取色" }).click();
  const btn = page.getByRole("button", { name: "從螢幕取色" });
  await btn.click();
  expect(await app.calls(/pick_screen_color/)).toEqual(["pick_screen_color"]);
  await expect(btn).toBeDisabled(); // 取色中
  // 後端:複製色碼後送出結果,再重新顯示視窗
  await app.emit("color-picked", { hex: "#4CC2FF", r: 76, g: 194, b: 255 });
  await app.show("button");
  await expect(btn).toBeEnabled();
  await expect(page.locator(".toast")).toHaveText("已複製 #4CC2FF");
  await expect(page.locator(".color-list li")).toHaveCount(1);
  await expect(page.locator(".swatch").first()).toHaveCSS("background-color", "rgb(76, 194, 255)");
  await page.getByRole("button", { name: "rgb(76, 194, 255)" }).click();
  expect((await app.calls(/copy_text/)).at(-1)).toBe('copy_text {"text":"rgb(76, 194, 255)"}');
  await page.getByRole("button", { name: "#4CC2FF" }).click();
  expect((await app.calls(/copy_text/)).at(-1)).toBe('copy_text {"text":"#4CC2FF"}');

  await app.emit("color-picked", { hex: "#1B1B1F", r: 27, g: 27, b: 31 });
  await app.emit("color-picked", { hex: "#4CC2FF", r: 76, g: 194, b: 255 });
  await expect(page.locator(".color-list li button:first-of-type")).toHaveText(["#4CC2FF", "#1B1B1F"]);
  await page.getByRole("button", { name: "清除" }).click();
  await expect(page.locator(".color-list li")).toHaveCount(0);
});

test("螢幕取色失敗時顯示原因", async ({ app, page }) => {
  await app.open({ tab: "tools" });
  await app.show("button");
  await page.getByRole("tab", { name: "螢幕取色" }).click();
  await app.emit("color-pick-failed", "無法擷取螢幕畫面");
  await expect(page.locator(".toast")).toHaveText("無法擷取螢幕畫面");
});

test("螢幕取字:辨識結果列在最近,可點選再次複製、重複內容不重複並可清除", async ({ app, page }) => {
  await app.open({ tab: "tools" });
  await app.show("button");
  await page.getByRole("tab", { name: "螢幕取字" }).click();
  const btn = page.getByRole("button", { name: "框選螢幕取字" });
  await btn.click();
  expect(await app.calls(/pick_screen_ocr/)).toEqual(["pick_screen_ocr"]);
  await expect(btn).toBeDisabled();

  await app.emit("ocr-picked", { text: "台北車站\nExit M3" });
  await app.show("button");
  await expect(btn).toBeEnabled();
  await expect(page.locator(".toast")).toHaveText("已複製辨識文字(12 字)");
  await expect(page.locator(".ocr-list li")).toHaveCount(1);

  await page.locator(".ocr-row").first().click();
  expect((await app.calls(/copy_text/)).at(-1)).toBe('copy_text {"text":"台北車站\\nExit M3"}');

  await app.emit("ocr-picked", { text: "訂單編號 20261207" });
  await app.emit("ocr-picked", { text: "台北車站\nExit M3" });
  await expect(page.locator(".ocr-text")).toHaveText(["台北車站\nExit M3", "訂單編號 20261207"]);

  await page.getByRole("button", { name: "清除" }).click();
  await expect(page.locator(".ocr-list li")).toHaveCount(0);
});

test("螢幕取字失敗或辨識不到文字時顯示原因", async ({ app, page }) => {
  await app.open({ tab: "tools" });
  await app.show("button");
  await page.getByRole("tab", { name: "螢幕取字" }).click();
  await app.emit("ocr-failed", "框選區域內辨識不到文字");
  await expect(page.locator(".toast")).toHaveText("框選區域內辨識不到文字");
});

test("在非工具分頁透過全域快捷鍵完成螢幕取字或取色時,會自動切到對應工具顯示結果與提示", async ({ app, page }) => {
  await app.open({ tab: "shots" });
  await app.emit("ocr-picked", { text: "全域快捷鍵辨識成功" });
  await app.show("button");
  await expect(page.getByRole("tab", { name: "工具" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "螢幕取字" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".ocr-text")).toHaveText(["全域快捷鍵辨識成功"]);
  await expect(page.locator(".toast")).toHaveText("已複製辨識文字(9 字)");

  await page.getByRole("tab", { name: "截圖" }).click();
  await app.emit("color-picked", { hex: "#FF6600", r: 255, g: 102, b: 0 });
  await expect(page.getByRole("tab", { name: "螢幕取色" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".color-list li button:first-of-type")).toHaveText(["#FF6600"]);
  await expect(page.locator(".toast")).toHaveText("已複製 #FF6600");
});
