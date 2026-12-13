import { test, expect, now } from "./fixtures";

test("截圖與剪貼圖片皆可從介面開啟「標註與美化」視窗", async ({ app, page }) => {
  await app.open({
    tab: "shots",
    shots: [{ id: "shot-1", path: "C:\\s\\demo.png", name: "demo.png", modifiedMs: now() }],
    clips: [{ id: 101, kind: "image", text: "", width: 800, height: 600, copiedMs: now() }],
  });
  await app.show("button");

  // 截圖分頁右鍵 → 標註與美化…
  await page.locator(".thumb").first().click({ button: "right" });
  await page.locator(".ctx-menu").getByRole("menuitem", { name: "標註與美化…" }).click();

  // 剪貼分頁圖片懸浮鈕 → 標註與美化
  await page.getByRole("tab", { name: "剪貼" }).click();
  const imgCard = page.locator(".clip.is-image");
  await imgCard.hover();
  await imgCard.getByRole("button", { name: "標註與美化" }).click();

  expect(await app.calls(/open_image_editor/)).toEqual([
    'open_image_editor {"source":"shot","id":"shot-1"}',
    'open_image_editor {"source":"clip","id":"101"}',
  ]);
});

test("圖片標註與簡報美化:可畫框、加編號與文字、復原重做、套用透明浮卡、複製與儲存", async ({ app, page }) => {
  await page.setViewportSize({ width: 1040, height: 700 });
  await app.open(
    {
      editorImage: { rev: 1, name: "report.png", width: 800, height: 500 },
      saveDialogResult: "D:\\slides\\report_final.png",
    },
    "/?view=editor",
  );

  const canvas = page.locator("canvas.ed-canvas");
  await expect(canvas).toBeVisible();
  await expect(page.locator(".ed-meta")).toContainText("report.png · 輸出 800 × 500");

  // 1. 畫一個矩形框選(預設工具)
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + 40, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + 180, box.y + 120);
  await page.mouse.up();
  await expect(page.locator(".ed-count")).toHaveText("已標註 1 處");

  // 2. 切到編號工具點兩下 → 自動遞增 #1、#2,下一個變 #3
  await page.getByRole("button", { name: /編號/ }).click();
  await page.mouse.click(box.x + 80, box.y + 80);
  await page.mouse.click(box.x + 140, box.y + 90);
  await expect(page.locator(".ed-count")).toHaveText("已標註 3 處");
  await expect(page.getByRole("button", { name: /編號 #3/ })).toBeVisible();

  // 3. 切到文字工具輸入標籤並 Enter 確認
  await page.getByRole("button", { name: "文字" }).click();
  await page.mouse.click(box.x + 100, box.y + 160);
  const textInput = page.locator(".ed-text-input");
  await expect(textInput).toBeFocused();
  await textInput.fill("本季成長 +24%");
  await textInput.press("Enter");
  await expect(page.locator(".ed-count")).toHaveText("已標註 4 處");

  // 4. Ctrl+Z 復原、Ctrl+Y 重做
  await page.keyboard.press("Control+z");
  await expect(page.locator(".ed-count")).toHaveText("已標註 3 處");
  await page.keyboard.press("Control+y");
  await expect(page.locator(".ed-count")).toHaveText("已標註 4 處");

  // 5. 套用「透明浮卡」簡報外框 → 輸出尺寸加大且留有投影空間
  await page.getByRole("radio", { name: "透明浮卡" }).click();
  await expect(page.locator(".ed-meta")).not.toContainText("輸出 800 × 500");

  // 6. 複製圖片、快速存截圖資料夾、另存圖片…
  await page.getByRole("button", { name: "複製圖片" }).click();
  await expect(page.locator(".ed-foot .msg.ok")).toContainText("已複製圖片");

  await page.getByRole("button", { name: "存到截圖資料夾" }).click();
  await expect(page.locator(".ed-foot .msg.ok")).toContainText("edit_20261213_130000.png");

  await page.getByRole("button", { name: "另存圖片…" }).click();
  await expect(page.locator(".ed-foot .msg.ok")).toContainText("已另存圖片：report_final.png");

  const copyCalls = await app.calls(/copy_edited_image/);
  expect(copyCalls).toHaveLength(1);
  expect(copyCalls[0]).toContain("data:image/png;base64,");
  expect((await app.calls(/save_edited_image_to_screenshots/)).length).toBe(1);
  expect((await app.calls(/save_edited_image_as/))[0]).toContain('"path":"D:\\\\slides\\\\report_final.png"');
});

test("圖片標註視窗:收到切換新圖事件時重置舊標註並保留簡報外框風格", async ({ app, page }) => {
  await page.setViewportSize({ width: 1040, height: 700 });
  await app.open(
    { editorImage: { rev: 1, name: "first.png", width: 640, height: 400 } },
    "/?view=editor",
  );
  const canvas = page.locator("canvas.ed-canvas");
  await expect(canvas).toBeVisible();
  await page.getByRole("radio", { name: "簡報白卡" }).click();
  await page.getByRole("button", { name: /編號/ }).click();
  const box = (await canvas.boundingBox())!;
  await page.mouse.click(box.x + 60, box.y + 60);
  await expect(page.locator(".ed-count")).toHaveText("已標註 1 處");

  await app.emit("editor-image-changed", { rev: 2, name: "second.png", width: 960, height: 540 });
  await expect(page.locator(".ed-meta")).toContainText("second.png");
  await expect(page.locator(".ed-count")).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "簡報白卡" })).toHaveAttribute("aria-checked", "true");
});

test("選取與移動工具(V):可選取拖曳移動、改色、雙擊修改文字並單獨刪除與復原", async ({ app, page }) => {
  await page.setViewportSize({ width: 1040, height: 700 });
  await app.open(
    { editorImage: { rev: 1, name: "slide.png", width: 800, height: 500 } },
    "/?view=editor",
  );
  const canvas = page.locator("canvas.ed-canvas");
  await expect(canvas).toBeVisible();
  const box = (await canvas.boundingBox())!;

  // 畫一個紅框(左上) + 放一個文字標籤(中間偏下)
  await page.mouse.move(box.x + 50, box.y + 50);
  await page.mouse.down();
  await page.mouse.move(box.x + 170, box.y + 130);
  await page.mouse.up();

  await page.keyboard.press("6");
  await page.mouse.click(box.x + 100, box.y + 220);
  await page.locator(".ed-text-input").fill("舊標題");
  await page.locator(".ed-text-input").press("Enter");
  await expect(page.locator(".ed-count")).toHaveText("已標註 2 處");

  // 按 V 切換到選取工具,點紅框拖曳往右移動 200px
  await page.keyboard.press("v");
  await expect(page.getByRole("button", { name: "選取" })).toHaveAttribute("aria-pressed", "true");
  await page.mouse.move(box.x + 100, box.y + 90);
  await page.mouse.down();
  await page.mouse.move(box.x + 300, box.y + 90);
  await page.mouse.up();
  await expect(page.locator(".ed-sel-hint")).toContainText("已選取");

  // 選中時直接點「簡報藍」換色,再按 Delete 單獨刪掉紅框(文字仍保留)
  await page.getByRole("button", { name: "簡報藍" }).click();
  await page.keyboard.press("Delete");
  await expect(page.locator(".ed-count")).toHaveText("已標註 1 處");
  await expect(page.locator(".ed-sel-hint")).toHaveCount(0);

  // Ctrl+Z 復原刪除 → 紅框回來變 2 處
  await page.keyboard.press("Control+z");
  await expect(page.locator(".ed-count")).toHaveText("已標註 2 處");

  // 雙擊文字標籤「舊標題」就地修改成「新標題」
  await page.mouse.dblclick(box.x + 130, box.y + 235);
  const editInput = page.locator(".ed-text-input");
  await expect(editInput).toHaveValue("舊標題");
  await editInput.fill("新標題");
  await editInput.press("Enter");
  await expect(page.locator(".ed-count")).toHaveText("已標註 2 處");

  // 在原紅框已移走後的舊位置點空白 → 取消選取;在新位置點 → 命中移動後的紅框
  await page.mouse.click(box.x + 70, box.y + 90);
  await expect(page.locator(".ed-sel-hint")).toHaveCount(0);
  await page.mouse.click(box.x + 300, box.y + 90);
  await expect(page.locator(".ed-sel-hint")).toContainText("已選取");
});

