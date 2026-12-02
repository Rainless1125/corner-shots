import { test, expect, now } from "./fixtures";

test("五個分頁都在,切換後會記住上次的分頁", async ({ app, page }) => {
  await app.open({ tab: "shots" });
  await app.show();
  await expect(page.locator(".tabs button")).toHaveText(["截圖", "剪貼簿", "釘選", "檔案", "捷徑"]);
  await page.getByRole("tab", { name: "捷徑" }).click();
  await expect(page.locator(".search input")).toHaveAttribute("placeholder", "搜尋捷徑");
  expect(await page.evaluate(() => localStorage.getItem("corner-shots.tab"))).toBe("shortcuts");
});

test("標題列:五個分頁 + 清除 + 主題 + × 不會溢出,筆數維持單行", async ({ app, page }) => {
  const files = Array.from({ length: 50 }, (_, i) => ({
    id: i, path: `C:\\a\\${i}.txt`, name: `${i}.txt`, dir: "C:\\a", isDir: false, exists: true, copiedMs: now(),
  }));
  await app.open({ tab: "files", files });
  await app.show("button");
  const header = page.locator("header");
  const { scroll, client } = await header.evaluate((h) => ({ scroll: h.scrollWidth, client: h.clientWidth }));
  expect(scroll).toBeLessThanOrEqual(client);
  await expect(page.locator(".count")).toHaveText("50 個");
  const count = (await page.locator(".count").boundingBox())!;
  expect(count.height).toBeLessThan(24); // 單行
  // 沒有被截斷成「50…」
  const clipped = await page.locator(".count").evaluate((el) => el.scrollWidth > el.clientWidth);
  expect(clipped).toBe(false);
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
