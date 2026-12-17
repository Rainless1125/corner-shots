import { test, expect, now } from "./fixtures";

const shots = Array.from({ length: 4 }, (_, i) => ({
  id: `id${i}`, path: `C:\\s\\${i}.png`, name: `Screenshot ${i}.png`, modifiedMs: now() - i * 60_000,
}));

test("點縮圖複製圖片;「移開即關」模式約 0.7 秒後收起", async ({ app, page }) => {
  await app.open({ shots });
  await app.show("leave");
  await page.locator(".thumb").first().click();
  await expect(page.locator(".thumb").first()).toContainText("已複製圖片");
  await expect.poll(() => app.calls(/copy_image|hide_popup/)).toEqual(['copy_image {"id":"id0"}', "hide_popup"]);
});

test("「點選 × 關閉」模式:複製後不收起,按 × 才收起", async ({ app, page }) => {
  await app.open({ shots });
  await app.show("button");
  await page.locator(".thumb").first().click();
  await page.waitForTimeout(1000);
  expect(await app.calls(/hide_popup/)).toEqual([]);
  await page.locator(".close-btn").click();
  expect(await app.calls(/hide_popup/)).toEqual(["hide_popup"]);
});

test("Shift+點擊複製路徑", async ({ app, page }) => {
  await app.open({ shots });
  await app.show("button");
  await page.locator(".thumb").nth(1).click({ modifiers: ["Shift"] });
  expect(await app.calls(/copy_path/)).toEqual(['copy_path {"id":"id1"}']);
});

test("右鍵選單留在視窗內;刪除需要按兩次才執行", async ({ app, page }) => {
  await app.open({ shots });
  await app.show("button");
  const last = (await page.locator(".thumb").nth(3).boundingBox())!;
  await page.mouse.click(last.x + last.width - 5, last.y + last.height - 5, { button: "right" });
  const menu = (await page.locator(".ctx-menu").boundingBox())!;
  expect(menu.x + menu.width).toBeLessThanOrEqual(420);
  expect(menu.y + menu.height).toBeLessThanOrEqual(560);

  await page.locator(".ctx-item", { hasText: "刪除到資源回收筒" }).click();
  await expect(page.locator(".ctx-item.armed")).toHaveText("再按一次確認刪除");
  expect(await app.calls(/trash_shot/)).toEqual([]);
  await page.locator(".ctx-item.armed").click();
  expect(await app.calls(/trash_shot/)).toEqual(['trash_shot {"id":"id3"}']);
});

test("WebView 內建右鍵選單被關閉,搜尋框保留", async ({ app, page }) => {
  await app.open({ shots });
  await app.show();
  const prevented = await page.evaluate(() => {
    const fire = (el: Element) => {
      const ev = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
      el.dispatchEvent(ev);
      return ev.defaultPrevented;
    };
    return { header: fire(document.querySelector("header")!), search: fire(document.querySelector(".search input")!) };
  });
  expect(prevented).toEqual({ header: true, search: false });
});

test("截圖分頁「立即截圖」按鈕:不溢出搜尋列,點擊呼叫系統內建截圖並處理失敗提示", async ({ app, page }) => {
  const many = Array.from({ length: 60 }, (_, i) => ({
    id: `s${i}`, path: `C:\\s\\${i}.png`, name: `Screenshot ${i}.png`, modifiedMs: now() - i * 1000,
  }));
  await app.open({ tab: "shots", shots: many });
  await app.show("button");

  const btn = page.getByRole("button", { name: "啟動內建截圖" });
  await expect(btn).toBeVisible();
  await expect(page.locator(".count")).toHaveText("60 張");

  // 驗證搜尋列含 60 張與截圖按鈕仍不溢出
  const { scroll, client } = await page.locator(".search-row").evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
  expect(scroll).toBeLessThanOrEqual(client);

  await btn.click();
  expect(await app.calls(/launch_screenshot/)).toEqual(["launch_screenshot"]);

  // 切換到其他分頁後按鈕自動隱藏,不干擾剪貼／檔案的「清除」鈕
  await page.getByRole("tab", { name: "剪貼" }).click();
  await expect(btn).toHaveCount(0);
});

test("啟動內建截圖失敗時顯示錯誤提示", async ({ app, page }) => {
  await app.open({ tab: "shots", shots, fail: { launch_screenshot: "無法啟動 Windows 內建截圖工具" } });
  await app.show("button");
  await page.getByRole("button", { name: "啟動內建截圖" }).click();
  await expect(page.locator(".toast")).toHaveText("無法啟動 Windows 內建截圖工具");
});

