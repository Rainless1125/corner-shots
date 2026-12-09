import { test, expect, now } from "./fixtures";

test("七個分頁都在,切換後會記住上次的分頁", async ({ app, page }) => {
  await app.open({ tab: "shots" });
  await app.show();
  await expect(page.locator(".tabs button")).toHaveText(["截圖", "剪貼", "釘選", "檔案", "捷徑", "便條", "工具"]);
  await page.getByRole("tab", { name: "捷徑" }).click();
  await expect(page.locator(".search input")).toHaveAttribute("placeholder", "搜尋捷徑");
  expect(await page.evaluate(() => localStorage.getItem("corner-shots.tab"))).toBe("shortcuts");
});

test("標題列與搜尋列:七個分頁、主題、× 與筆數、清除都不會溢出,筆數維持單行且不被截斷", async ({ app, page }) => {
  const files = Array.from({ length: 50 }, (_, i) => ({
    id: i, path: `C:\\a\\${i}.txt`, name: `${i}.txt`, dir: "C:\\a", isDir: false, exists: true, copiedMs: now(),
  }));
  await app.open({ tab: "files", files });
  await app.show("button");
  await expect(page.locator(".tabs button")).toHaveCount(7);
  for (const sel of ["header", ".search-row", ".tabs"]) {
    const { scroll, client } = await page.locator(sel).evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
    expect(scroll, sel).toBeLessThanOrEqual(client);
  }
  // 每個分頁名稱都完整顯示(沒有被擠到截斷)
  const clippedTabs = await page.locator(".tabs button").evaluateAll((bs) => bs.filter((b) => b.scrollWidth > b.clientWidth).length);
  expect(clippedTabs).toBe(0);
  await expect(page.locator(".count")).toHaveText("50 個");
  const count = (await page.locator(".count").boundingBox())!;
  expect(count.height).toBeLessThan(24); // 單行
  const clipped = await page.locator(".count").evaluate((el) => el.scrollWidth > el.clientWidth);
  expect(clipped).toBe(false);
  await expect(page.getByRole("button", { name: "清除" })).toBeVisible();
});

test("搜尋框聚焦時允許取得焦點並暫停自動收起,離開後恢復", async ({ app, page }) => {
  await app.open();
  await app.show();
  await page.locator(".search input").focus();
  await page.locator(".search input").blur();
  expect(await app.calls(/set_popup_focusable|set_popup_hold/)).toEqual([
    'set_popup_focusable {"focusable":true}',
    'set_popup_hold {"hold":true}',
    'set_popup_focusable {"focusable":false}',
    'set_popup_hold {"hold":false}',
  ]);
});

test("視窗收起時清空內容,釋放縮圖與清單", async ({ app, page }) => {
  await app.open({ shots: [{ id: "a", path: "C:\\s\\a.png", name: "a.png", modifiedMs: now() }] });
  await app.show();
  await expect(page.locator(".thumb")).toHaveCount(1);
  await app.emit("popup-hiding");
  await expect(page.locator(".thumb")).toHaveCount(0);
});

test("搜尋時非截圖分頁也顯示篩選後的筆數", async ({ app, page }) => {
  await app.open({
    tab: "clips",
    clips: [
      { id: 1, text: "alpha note", copiedMs: now() },
      { id: 2, text: "beta item", copiedMs: now() - 1000 },
      { id: 3, text: "alpha second", copiedMs: now() - 2000 },
    ],
  });
  await app.show("button");
  await expect(page.locator(".count")).toHaveText("3 筆");
  await page.locator(".search input").fill("alpha");
  await expect(page.locator(".count")).toHaveText("2 筆");
});

test("複製後若立刻切換分頁或重新彈出,舊的自動收起計時器會取消", async ({ app, page }) => {
  await app.open({ shots: [{ id: "a", path: "C:\\s\\a.png", name: "a.png", modifiedMs: now() }] });
  await app.show("leave");
  await page.locator(".thumb").first().click();
  await page.getByRole("tab", { name: "剪貼" }).click();
  await page.waitForTimeout(900);
  expect(await app.calls(/hide_popup/)).toEqual([]);
});
