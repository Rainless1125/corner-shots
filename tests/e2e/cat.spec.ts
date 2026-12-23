import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/** 房間座標（192×96）換成畫面位置 */
async function roomPoint(page: Page, x: number, y: number) {
  const b = (await page.locator(".cat-canvas").boundingBox())!;
  return { x: b.x + (x / 192) * b.width, y: b.y + (y / 96) * b.height };
}
async function clickRoom(page: Page, x: number, y: number) {
  const p = await roomPoint(page, x, y);
  await page.mouse.click(p.x, p.y);
}
/** 等牠跑來迎接、坐定在房間中央（跑約 1 秒） */
async function catSettled(page: Page) {
  await expect(page.locator(".cat-speech")).toBeVisible();
  await page.waitForTimeout(1500);
}

test.describe("工具分頁：療癒貓咪（像素風）", () => {
  test("可切換至療癒貓咪、摸摸頭、揮動逗貓棒互動並正常顯示狀態", async ({ app, page }) => {
    await app.open({ tab: "tools" });
    await app.show("button");

    // 四個工具子分頁不應溢出寬度
    const tabsBox = (await page.locator(".tool-tabs").boundingBox())!;
    const panelBox = (await page.locator("main.panel").boundingBox())!;
    expect(tabsBox.x + tabsBox.width).toBeLessThanOrEqual(panelBox.x + panelBox.width);

    await page.getByRole("tab", { name: "療癒貓咪" }).click();
    await expect(page.locator(".cat-name")).toHaveText("橘子");
    await expect(page.locator(".cat-lv")).toContainText("Lv.1");
    await expect(page.locator(".cat-can-pill")).toContainText("3");

    // 直接點擊貓咪摸摸頭
    await catSettled(page);
    await clickRoom(page, 98, 68);
    await expect(page.locator(".cat-stat-val").first()).toHaveText("5 / 60");
    await expect(page.locator(".cat-speech")).toBeVisible();

    // 開啟逗貓棒並在畫布點擊撲抓
    await page.getByRole("button", { name: "逗貓棒" }).click();
    await expect(page.getByRole("button", { name: "收起逗貓棒" })).toHaveAttribute("aria-pressed", "true");
    await clickRoom(page, 92, 60);
    await expect(page.locator(".cat-stat-val").first()).toHaveText("17 / 60");

    expect(await app.calls(/^pet_cat$/)).toEqual(["pet_cat"]);
    expect(await app.calls(/^play_cat$/)).toEqual(["play_cat"]);
  });

  test("餵食罐頭會消耗罐頭、獲得 +40 EXP 並觸發升級，吃光後停用按鈕", async ({ app, page }) => {
    await app.open({
      tab: "tools",
      cat: { cans: 1, level: 1, exp: 30, hunger: 55, mood: 75 },
    });
    await app.show("button");
    await page.getByRole("tab", { name: "療癒貓咪" }).click();

    const feedBtn = page.getByRole("button", { name: /餵罐頭/ });
    await expect(feedBtn).toHaveText("餵罐頭 (1)");
    await feedBtn.click();

    await expect(page.locator(".cat-lv")).toContainText("Lv.2");
    await expect(page.locator(".cat-stat-val").first()).toHaveText("10 / 95");
    await expect(page.locator(".toast")).toContainText("升到 Lv.2");
    await expect(feedBtn).toHaveText("餵罐頭 (0)");
    await expect(feedBtn).toBeDisabled();
  });

  test("可改名（含焦點保護）、切換花色與配戴已解鎖配件，且介面不顯示重讀 JSON 按鈕", async ({ app, page }) => {
    await app.open({
      tab: "tools",
      cat: { name: "橘子", level: 2, cans: 3 },
    });
    await app.show("button");
    await page.getByRole("tab", { name: "療癒貓咪" }).click();

    await page.getByRole("button", { name: "改名・外觀" }).click();
    const nameInput = page.getByLabel("貓咪名字");
    await nameInput.click();
    await nameInput.fill("麻糬");
    await nameInput.press("Enter");

    await expect(page.locator(".cat-name")).toHaveText("麻糬");
    await expect(page.locator(".toast")).toContainText("麻糬");
    expect(await app.calls(/set_popup_focusable/)).toContain('set_popup_focusable {"focusable":true}');

    // 切換三花貓
    await page.getByRole("button", { name: "三花" }).click();
    await expect(page.getByRole("button", { name: "三花" })).toHaveAttribute("aria-pressed", "true");

    // Lv.2 可配戴紅領結，但 Lv.10 皇冠應停用
    await page.getByRole("button", { name: "紅領結" }).click();
    await expect(page.getByRole("button", { name: "紅領結" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: /主子皇冠/ })).toBeDisabled();

    // 模擬後端 30 分鐘獎勵推送事件
    await app.emit("cat-changed", {
      name: "麻糬",
      coat: "calico",
      accessory: "bow",
      level: 2,
      exp: 25,
      expToNext: 95,
      cans: 4,
      mood: 85,
      hunger: 75,
      totalMinutes: 30,
      progressSeconds: 0,
      nextRewardSecs: 1800,
      totalPets: 0,
      totalFeeds: 0,
      totalPlays: 0,
      adoptedAt: 1,
    });
    await expect(page.locator(".cat-can-pill")).toContainText("4");
    await expect(page.locator(".cat-foot-meta")).toContainText("已陪伴 30 分鐘");

    // 介面不主動顯示重讀 JSON 按鈕
    await expect(page.getByRole("button", { name: /重讀/ })).toHaveCount(0);
  });

  test("升級台詞不會被閒聊蓋掉，而且等牠吃到才慶祝", async ({ app, page }) => {
    await app.open({ tab: "tools", cat: { cans: 1, level: 1, exp: 30 } });
    await app.show("button");
    await page.getByRole("tab", { name: "療癒貓咪" }).click();
    await catSettled(page);

    await page.getByRole("button", { name: /餵罐頭/ }).click();
    await expect(page.locator(".cat-speech")).toContainText(/罐/);
    await expect(page.locator(".toast")).toContainText("升到 Lv.2");
    await expect(page.locator(".cat-speech")).toContainText("升到 Lv.2");
    // 提示訊息出現又消失會讓主畫面重繪，台詞仍要留著
    await page.waitForTimeout(1200);
    await expect(page.locator(".cat-speech")).toContainText("升到 Lv.2");
    // 只在打開時載入一次
    expect(await app.calls(/^get_cat$/)).toHaveLength(1);
  });

  test("吃飯途中摸牠不會讓罐頭消失", async ({ app, page }) => {
    await app.open({ tab: "tools", cat: { cans: 2, hunger: 60 } });
    await app.show("button");
    await page.getByRole("tab", { name: "療癒貓咪" }).click();
    await catSettled(page);
    const feed = page.getByRole("button", { name: /餵罐頭/ });
    await feed.click();
    await expect(feed).toBeDisabled();
    await page.getByRole("button", { name: "摸摸頭" }).click();
    await expect(page.locator(".cat-speech")).toContainText(/吃完|再摸/);
    // 繼續走到碗邊把飯吃完，之後才能再餵
    await expect(page.locator(".cat-float")).toHaveText("+40 EXP");
    await expect(feed).toBeEnabled();
  });

  test("點空牆不算摸頭；逗貓棒不動時不會一直撲", async ({ app, page }) => {
    await app.open({ tab: "tools" });
    await app.show("button");
    await page.getByRole("tab", { name: "療癒貓咪" }).click();
    await catSettled(page);
    await clickRoom(page, 10, 10);
    expect(await app.calls(/^pet_cat$/)).toHaveLength(0);

    await page.getByRole("button", { name: "逗貓棒" }).click();
    const p = await roomPoint(page, 100, 60);
    await page.mouse.move(p.x, p.y);
    await page.waitForTimeout(4500);
    expect((await app.calls(/^play_cat$/)).length).toBeLessThanOrEqual(1);
  });

  test("收起期間拿到的罐頭，打開時才慶祝", async ({ app, page }) => {
    await app.open({ tab: "tools", cat: { cans: 3 } });
    await app.show("button");
    await page.getByRole("tab", { name: "療癒貓咪" }).click();
    await catSettled(page);
    await app.emit("popup-hiding");
    await page.evaluate(() => {
      const c = (window as any).__mock.state.cat;
      c.cans = 5;
      c.totalMinutes = 60;
    });
    await page.waitForTimeout(400);
    await app.show("button");
    await expect(page.locator(".cat-speech")).toContainText("攢了 2 個罐頭");
    await expect(page.locator(".cat-can-pill")).toContainText("5");
  });

  test("改名後仍可接著輸入（視窗維持可取得焦點）", async ({ app, page }) => {
    await app.open({ tab: "tools" });
    await app.show("button");
    await page.getByRole("tab", { name: "療癒貓咪" }).click();
    await page.getByRole("button", { name: "改名・外觀" }).click();
    const input = page.getByLabel("貓咪名字");
    await input.click();
    await input.fill("麻糬");
    await input.press("Enter");
    await expect(page.locator(".toast")).toContainText("麻糬");
    await expect(input).toBeFocused();
    expect((await app.calls(/set_popup_focusable/)).at(-1)).toContain("true");
  });

  test("視窗隱藏或切到別的分頁時動畫完全停止,回來才繼續", async ({ app, page }) => {
    await page.addInitScript(() => {
      const w = window as any;
      w.__draws = 0;
      const put = CanvasRenderingContext2D.prototype.putImageData;
      CanvasRenderingContext2D.prototype.putImageData = function (...a: any[]) { w.__draws++; return (put as any).apply(this, a); };
    });
    await app.open({ tab: "tools" });
    await app.show("button");
    await page.getByRole("tab", { name: "療癒貓咪" }).click();
    const drawn = async () => {
      const a = await page.evaluate(() => (window as any).__draws);
      await page.waitForTimeout(400);
      return (await page.evaluate(() => (window as any).__draws)) - a;
    };
    await expect.poll(drawn).toBeGreaterThan(2);
    await app.emit("popup-hiding");
    await page.waitForTimeout(100);
    expect(await drawn()).toBe(0);
    await app.show("button");
    await expect.poll(drawn).toBeGreaterThan(2);
    await page.getByRole("tab", { name: "便條" }).click();
    await page.waitForTimeout(100);
    expect(await drawn()).toBe(0);
  });

  test("逗貓時隱藏系統鼠標,收起後恢復", async ({ app, page }) => {
    await app.open({ tab: "tools" });
    await app.show("button");
    await page.getByRole("tab", { name: "療癒貓咪" }).click();
    const canvas = page.locator(".cat-canvas");
    await page.getByRole("button", { name: "逗貓棒" }).click();
    await canvas.hover();
    await expect(canvas).toHaveCSS("cursor", "none");
    await page.getByRole("button", { name: "收起逗貓棒" }).click();
    await expect(canvas).not.toHaveCSS("cursor", "none");
  });
});
