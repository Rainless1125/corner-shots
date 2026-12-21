import { expect, now, test } from "./fixtures";

const PIN_SAMPLE = {
  id: 1,
  name: "2026-12-21_report.png",
  width: 640,
  height: 400,
  baseWidth: 640,
  baseHeight: 400,
  initialZoom: 1,
};

test.describe("圖片釘選到螢幕最上層（螢幕對照浮窗）", () => {
  test("從截圖右鍵選單釘選到螢幕最上層", async ({ app, page }) => {
    await app.open({
      tab: "shots",
      shots: [{ id: "shot-1", path: "C:\\s\\report.png", name: "report.png", modifiedMs: now() }],
    });
    await app.show();

    await page.locator(".thumb").first().click({ button: "right" });
    await page.getByRole("menuitem", { name: "釘選到螢幕最上層" }).click();

    expect(await app.calls(/^pin_image /)).toEqual(['pin_image {"source":"shot","id":"shot-1"}']);
  });

  test("從剪貼分頁圖片懸浮按鈕與右鍵選單皆可釘選到螢幕最上層", async ({ app, page }) => {
    await app.open({
      tab: "clips",
      clips: [{ id: 42, kind: "image", text: "", width: 800, height: 450, copiedMs: now() }],
    });
    await app.show();

    const clip = page.locator(".clip.is-image").first();
    await clip.hover();
    await clip.getByRole("button", { name: "釘選到螢幕最上層" }).click();

    await clip.click({ button: "right" });
    await page.getByRole("menuitem", { name: "釘選到螢幕最上層" }).click();

    expect(await app.calls(/^pin_image /)).toEqual([
      'pin_image {"source":"clip","id":"42"}',
      'pin_image {"source":"clip","id":"42"}',
    ]);
  });

  test("在圖片標註與簡報美化視窗底部可將目前成品直接釘選到螢幕", async ({ app, page }) => {
    await page.setViewportSize({ width: 1040, height: 700 });
    await app.open({ editorImage: { rev: 1, name: "demo.png", width: 640, height: 400 } }, "/?view=editor");
    await expect(page.locator(".ed-canvas")).toBeVisible();

    await page.getByRole("button", { name: "釘選到螢幕" }).click();
    await expect(page.locator(".ed-foot .msg.ok")).toContainText("已釘選到螢幕最上層");

    const pinCalls = await app.calls(/^pin_edited_image /);
    expect(pinCalls).toHaveLength(1);
    const payload = JSON.parse(pinCalls[0].replace(/^pin_edited_image /, ""));
    expect(payload.name).toBe("demo.png");
    expect(payload.pngBase64).toMatch(/^data:image\/png;base64,/);
  });

  test("浮窗支援滾輪縮放、Ctrl+滾輪調透明度、0 還原與 Ctrl+C 複製", async ({ app, page }) => {
    await page.setViewportSize({ width: 640, height: 400 });
    await app.open({ pinImage: PIN_SAMPLE }, "/?view=pin&id=1");

    const win = page.locator(".pin-win");
    const frame = page.locator(".pin-frame");
    const hud = page.locator(".pin-hud");
    await expect(page.locator(".pin-img")).toBeVisible();
    await expect(page.locator(".pin-bar-zoom")).toHaveText("100%");

    // 向上滾輪放大
    await win.hover();
    await page.mouse.wheel(0, -120);
    await expect(page.locator(".pin-bar-zoom")).toHaveText("112%");
    await expect(hud).toHaveText("112%");

    // 按 0 還原 100%
    await page.keyboard.press("0");
    await expect(page.locator(".pin-bar-zoom")).toHaveText("100%");
    await expect(hud).toHaveText("100%");

    // Ctrl + 向下滾輪降低透明度
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, 120);
    await page.mouse.wheel(0, 120);
    await page.keyboard.up("Control");
    await expect(hud).toHaveText("透明度 80%");
    await expect(frame).toHaveCSS("opacity", "0.8");

    // Ctrl+C 複製圖片
    await page.keyboard.press("Control+c");
    await expect(hud).toHaveText("已複製圖片");
    expect(await app.calls(/^copy_pin_image /)).toEqual(['copy_pin_image {"id":1}']);

    // 確認 resize_pin_window 曾以對應縮放比呼叫
    const resizes = await app.calls(/^resize_pin_window /);
    expect(resizes).toContain('resize_pin_window {"id":1,"zoom":1.12}');
    expect(resizes).toContain('resize_pin_window {"id":1,"zoom":1}');
  });

  test("浮窗支援拖曳移動、雙擊關閉、Esc 關閉，且右鍵選單開著時 Esc 只關選單", async ({ app, page }) => {
    await page.setViewportSize({ width: 640, height: 400 });
    await app.open({ pinImage: PIN_SAMPLE }, "/?view=pin&id=1");
    await expect(page.locator(".pin-img")).toBeVisible();

    // 按住拖曳 >= 3px 啟動原生拖曳
    await page.mouse.move(200, 200);
    await page.mouse.down();
    await page.mouse.move(225, 215);
    await page.mouse.up();
    expect(await app.calls(/^pin_start_drag$/)).toEqual(["pin_start_drag"]);

    // 右鍵選單開著時，按 Esc 只關閉選單，不關浮窗
    await page.locator(".pin-win").click({ button: "right", position: { x: 180, y: 140 } });
    await expect(page.getByRole("menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    expect(await app.calls(/^close_pin_window /)).toEqual([]);

    // 透過右鍵選單快速設定透明度 50% 與開啟標註視窗、關閉全部
    await page.locator(".pin-win").click({ button: "right", position: { x: 180, y: 140 } });
    await page.getByRole("menuitem", { name: "透明度 50%" }).click();
    await expect(page.locator(".pin-frame")).toHaveCSS("opacity", "0.5");

    await page.locator(".pin-win").click({ button: "right", position: { x: 180, y: 140 } });
    await page.getByRole("menuitem", { name: "標註與美化…" }).click();
    expect(await app.calls(/^open_pin_in_editor /)).toEqual(['open_pin_in_editor {"id":1}']);

    await page.locator(".pin-win").click({ button: "right", position: { x: 180, y: 140 } });
    await page.getByRole("menuitem", { name: "關閉全部釘選浮窗" }).click();
    expect(await app.calls(/^close_all_pin_windows$/)).toEqual(["close_all_pin_windows"]);

    // 雙擊圖片關閉浮窗（不應再多呼叫 pin_start_drag）
    await page.locator(".pin-win").dblclick({ position: { x: 240, y: 200 } });
    expect(await app.calls(/^close_pin_window /)).toEqual(['close_pin_window {"id":1}']);
    expect(await app.calls(/^pin_start_drag$/)).toHaveLength(1);

    // Esc 關閉浮窗
    await page.keyboard.press("Escape");
    expect(await app.calls(/^close_pin_window /)).toHaveLength(2);
  });

  test("找不到釘選圖片時顯示友善提示", async ({ app, page }) => {
    await page.setViewportSize({ width: 320, height: 200 });
    await app.open({ pinImage: null }, "/?view=pin&id=99");
    await expect(page.locator(".pin-error")).toHaveText("找不到這張釘選圖片");
  });
});
