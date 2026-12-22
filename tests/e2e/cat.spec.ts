import { expect, test } from "./fixtures";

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

    // 直接點擊像素畫布摸摸頭
    await page.locator(".cat-canvas").click();
    await expect(page.locator(".cat-stat-val").first()).toHaveText("5 / 60");
    await expect(page.locator(".cat-speech")).toBeVisible();

    // 開啟逗貓棒並在畫布點擊撲抓
    await page.getByRole("button", { name: "逗貓棒" }).click();
    await expect(page.getByRole("button", { name: "收起逗貓棒" })).toHaveAttribute("aria-pressed", "true");
    await page.locator(".cat-canvas").click();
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

  test("可改名（含焦點保護）、切換花色、配戴已解鎖配件，以及重讀 data/cat.json", async ({ app, page }) => {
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

    // 點重讀 JSON 呼叫 reload_cat
    await page.getByRole("button", { name: "重讀 JSON" }).click();
    expect(await app.calls(/^reload_cat$/)).toEqual(["reload_cat"]);
  });
});
