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

test("文字標註底色開關:可切換「底色／純字」並支援選取後即時切換、復原與記憶偏好", async ({ app, page }) => {
  await page.setViewportSize({ width: 1040, height: 700 });
  await app.open(
    { editorImage: { rev: 1, name: "text_bg.png", width: 800, height: 500 } },
    "/?view=editor",
  );
  const canvas = page.locator("canvas.ed-canvas");
  await expect(canvas).toBeVisible();
  const box = (await canvas.boundingBox())!;

  // 預設在「框選」工具不顯示文字背景切換;切到「文字(6)」才顯示,且預設為「底色」
  const bgGroup = page.getByRole("radiogroup", { name: "文字背景樣式" });
  await expect(bgGroup).toHaveCount(0);
  await page.keyboard.press("6");
  await expect(bgGroup).toBeVisible();
  await expect(bgGroup.getByRole("radio", { name: "底色" })).toHaveAttribute("aria-checked", "true");

  // 切換為「純字」(無底色),放置文字並檢查左上角邊緣像素保持底圖藍色(未填滿紅色膠囊底)
  await bgGroup.getByRole("radio", { name: "純字" }).click();
  await expect(bgGroup.getByRole("radio", { name: "純字" })).toHaveAttribute("aria-checked", "true");
  await page.mouse.click(box.x + 80, box.y + 80);
  await expect(page.getByLabel("文字加上底色")).not.toBeChecked();
  await page.locator(".ed-text-input").fill("無底色文字");
  await page.locator(".ed-text-input").press("Enter");
  await expect(page.locator(".ed-count")).toHaveText("已標註 1 處");

  const sampleRgb = async (imgX: number, imgY: number) =>
    canvas.evaluate((el, [x, y]) => {
      const ctx = (el as HTMLCanvasElement).getContext("2d")!;
      const d = ctx.getImageData(x, y, 1, 1).data;
      return [d[0], d[1], d[2]];
    }, [imgX, imgY] as const);

  // 原圖是 #3b82f6 (59, 130, 246),純字左上內角像素不應被填成簡報紅 (#EF4444 -> r≈239)
  const scaleX = 800 / box.width;
  const scaleY = 500 / box.height;
  const cornerX = Math.round(80 * scaleX) + 4;
  const cornerY = Math.round(80 * scaleY) + 4;
  const plainRgb = await sampleRgb(cornerX, cornerY);
  expect(plainRgb[2]).toBeGreaterThan(plainRgb[0]); // 仍為原圖偏藍背景,而非紅色底框

  // 切到「選取(V)」點中該純字 → 頂部顯示「純字」選中 → 點「底色」即時加上實心紅底
  await page.keyboard.press("v");
  await page.mouse.click(box.x + 110, box.y + 94);
  await expect(bgGroup).toBeVisible();
  await expect(bgGroup.getByRole("radio", { name: "純字" })).toHaveAttribute("aria-checked", "true");
  await bgGroup.getByRole("radio", { name: "底色" }).click();
  await expect(bgGroup.getByRole("radio", { name: "底色" })).toHaveAttribute("aria-checked", "true");

  // 加上底色後,同一個左上角像素變成實心簡報紅(r > b)
  const pillRgb = await sampleRgb(cornerX, cornerY);
  expect(pillRgb[0]).toBeGreaterThan(200);
  expect(pillRgb[0]).toBeGreaterThan(pillRgb[2]);

  // Ctrl+Z 復原 → 變回「純字」
  await page.keyboard.press("Control+z");
  await expect(bgGroup.getByRole("radio", { name: "純字" })).toHaveAttribute("aria-checked", "true");
});

test("標註 2.0:支援裁切與比例鎖定(C)、聚光燈聚焦(7)與常用色票庫連動選色", async ({ app, page }) => {
  await page.setViewportSize({ width: 1040, height: 700 });
  await app.open(
    {
      editorImage: { rev: 1, name: "deck.png", width: 800, height: 500 },
      palettes: [
        {
          id: 1,
          name: "公司品牌色",
          colors: [{ hex: "#0F766E", name: "品牌青", r: 15, g: 118, b: 110 }],
        },
      ],
    },
    "/?view=editor",
  );
  const canvas = page.locator("canvas.ed-canvas");
  await expect(canvas).toBeVisible();

  // 驗證 1040px 寬度下頂部工具列維持單列不換行
  const topBar = page.locator("header.ed-top");
  const hNormal = (await topBar.boundingBox())!.height;
  expect(hNormal).toBeLessThan(56);

  // 1. 常用色票庫連動:點選品牌青並畫出標註
  await page.getByRole("button", { name: "常用色票庫" }).click();
  await expect(page.getByRole("dialog", { name: "常用色票庫選色" })).toContainText("公司品牌色");
  await page.getByRole("button", { name: "品牌青" }).click();
  await expect(page.getByRole("button", { name: "常用色票庫" })).toHaveClass(/on/);

  // 2. 聚光燈(7):框出右側聚焦區,驗證框外壓暗、框內維持原圖亮藍
  await page.keyboard.press("7");
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.75);
  await page.mouse.up();
  await expect(page.locator(".ed-count")).toHaveText("已標註 1 處");

  const [litBlue, dimBlue] = await canvas.evaluate((el) => {
    const ctx = (el as HTMLCanvasElement).getContext("2d")!;
    const lit = ctx.getImageData(540, 240, 1, 1).data[2];
    const dim = ctx.getImageData(40, 40, 1, 1).data[2];
    return [lit, dim];
  });
  expect(litBlue).toBeGreaterThan(200); // 聚光窗口維持原圖亮藍 (#3b82f6 -> b=246)
  expect(dimBlue).toBeLessThan(150);    // 窗口外被壓暗

  // 3. 裁切(C):套用 1:1 比例(800x500 -> 500x500),確認輸出尺寸更新且 Ctrl+Z 可復原裁切
  await page.keyboard.press("c");
  const cropBar = page.getByRole("toolbar", { name: "裁切選項" });
  await expect(cropBar).toBeVisible();
  await cropBar.getByRole("radio", { name: "1:1" }).click();
  await expect(cropBar.locator(".ed-crop-dim")).toHaveText("500 × 500");
  await cropBar.getByRole("button", { name: "套用裁切" }).click();
  await expect(cropBar).toHaveCount(0);
  await expect(page.locator(".ed-meta")).toContainText("輸出 500 × 500");
  await expect(page.locator(".ed-meta")).toContainText("已裁切");

  // Ctrl+Z 復原裁切 → 回到 800 × 500
  await page.keyboard.press("Control+z");
  await expect(page.locator(".ed-meta")).toContainText("輸出 800 × 500");

  // 4. 驗證最寬狀態(新增並選取文字標註,同時顯示 底色/純字 與 刪除 鈕)在 1040px 下仍維持單列不換行
  await page.keyboard.press("6");
  const curBox = (await canvas.boundingBox())!;
  await page.mouse.click(curBox.x + 120, curBox.y + 120);
  await page.locator(".ed-text-input").fill("焦點");
  await page.locator(".ed-text-input").press("Enter");
  await page.keyboard.press("v");
  await page.mouse.click(curBox.x + 135, curBox.y + 130);
  await expect(page.getByRole("button", { name: "刪除" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "底色" })).toBeVisible();
  expect((await topBar.boundingBox())!.height).toBeLessThan(56);
});

test("快速回選取模式(右鍵 / Esc / 單點既有標註)與 32 種辦公圖示(8)支援選色與純圖示／圓底徽章", async ({ app, page }) => {
  await page.setViewportSize({ width: 1040, height: 700 });
  await app.open(
    {
      editorImage: { rev: 1, name: "mail_guide.png", width: 800, height: 500 },
      palettes: [
        {
          id: 1,
          name: "公司品牌色",
          colors: [{ hex: "#0F766E", name: "品牌青", r: 15, g: 118, b: 110 }],
        },
      ],
    },
    "/?view=editor",
  );
  const canvas = page.locator("canvas.ed-canvas");
  await expect(canvas).toBeVisible();
  const box = (await canvas.boundingBox())!;

  // 1. 驗證 10 個工具全列時頂部工具列在 1040px 下維持單列不換行
  const topBar = page.locator("header.ed-top");
  expect((await topBar.boundingBox())!.height).toBeLessThan(56);

  // 2. 切到圖示工具(8) → 驗證底部浮動列與全部 32 種圖示總覽
  await page.keyboard.press("8");
  const stampBar = page.getByRole("toolbar", { name: "常用圖示選項" });
  await expect(stampBar).toBeVisible();

  await stampBar.getByRole("button", { name: /全部 32/ }).click();
  const pop = page.getByRole("dialog", { name: "全部常用圖示" });
  await expect(pop).toBeVisible();
  await expect(pop.locator(".ed-stamp-cat")).toHaveCount(4);
  await expect(pop.locator(".ed-stamp-cell")).toHaveCount(32);

  // Esc 先關閉圖示浮窗,仍維持在圖示工具
  await page.keyboard.press("Escape");
  await expect(pop).toHaveCount(0);
  await expect(page.getByRole("button", { name: "圖示" })).toHaveAttribute("aria-pressed", "true");

  // 再開浮窗選擇「信件」並套用公司品牌色 #0F766E,切換為「圓底徽章」蓋章
  await stampBar.getByRole("button", { name: /全部 32/ }).click();
  await pop.getByRole("button", { name: "信件" }).click();
  await expect(pop).toHaveCount(0);
  await stampBar.getByRole("radio", { name: "圓底徽章" }).click();

  await page.getByRole("button", { name: "常用色票庫" }).click();
  await page.getByRole("button", { name: "品牌青" }).click();

  await page.mouse.click(box.x + box.width * 0.35, box.y + box.height * 0.45);
  await expect(page.locator(".ed-count")).toHaveText("已標註 1 處");

  // 驗證畫布像素確實渲染出品牌青圓底 (#0F766E -> r=15, g=118, b=110)
  const stampedRgb = await canvas.evaluate((el) => {
    const ctx = (el as HTMLCanvasElement).getContext("2d")!;
    // 徽章圓底邊緣(避開正中央白色信件線條)
    const d = ctx.getImageData(Math.round(800 * 0.35), Math.round(500 * 0.45) - 16, 1, 1).data;
    return [d[0], d[1], d[2]];
  });
  expect(stampedRgb[1]).toBeGreaterThan(95);
  expect(stampedRgb[0]).toBeLessThan(60);

  // 3. 畫布右鍵點在剛蓋的圖示上 → 直接切回選取模式並選中它!
  await page.mouse.click(box.x + box.width * 0.35, box.y + box.height * 0.45, { button: "right" });
  await expect(page.getByRole("button", { name: "選取" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "刪除" })).toBeVisible();
  // 選中圖示時底部圖示列仍顯示,且可即時切回「純圖示」並更換為「打勾」
  await expect(stampBar).toBeVisible();
  await stampBar.getByRole("radio", { name: "純圖示" }).click();
  await stampBar.getByRole("button", { name: "打勾" }).click();

  // 4. 切回框選工具(1)後,按 Esc 立即退回選取模式
  await page.keyboard.press("1");
  await expect(page.getByRole("button", { name: "框選" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "選取" })).toHaveAttribute("aria-pressed", "true");

  // 5. 在框選工具下,對已放好的圖示「只點一下沒拖曳」→ 自動切回選取並選中它
  await page.keyboard.press("1");
  await page.mouse.click(box.x + box.width * 0.35, box.y + box.height * 0.45);
  await expect(page.getByRole("button", { name: "選取" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "刪除" })).toBeVisible();
  // 確認沒有誤增極小空框
  await expect(page.locator(".ed-count")).toHaveText("已標註 1 處");
});

