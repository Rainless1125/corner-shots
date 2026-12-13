import { test, expect, now } from "./fixtures";

const clips = [
  { id: 1, text: "https://github.com/Rainless1125/corner-shots", copiedMs: now() },
  { id: 2, text: "明天下午三點開會", copiedMs: now() - 60_000 },
];
const pins = [
  { id: 11, text: "台北市信義區信義路五段 7 號", copiedMs: now() },
  { id: 12, text: "您好,感謝來信!", copiedMs: now() },
  { id: 13, text: "git tag -a v1.0.0", copiedMs: now() },
];

test("剪貼簿按 ☆ 釘選:項目移到「釘選」分頁並顯示提示", async ({ app, page }) => {
  await app.open({ tab: "clips", clips, pins: [] });
  await app.show("button");
  await page.locator(".clip").nth(1).hover();
  await page.locator(".clip").nth(1).locator(".clip-btn.pin").click();
  await expect(page.locator(".toast")).toContainText("已釘選");
  await expect(page.locator(".clip")).toHaveCount(1);
  await page.getByRole("tab", { name: "釘選" }).click();
  await expect(page.locator(".clip-text")).toHaveText(["明天下午三點開會"]);
});

test("清除剪貼簿需要按兩次", async ({ app, page }) => {
  await app.open({ tab: "clips", clips });
  await app.show("button");
  await page.getByRole("button", { name: "清除" }).click();
  await expect(page.getByRole("button", { name: "確定清除?" })).toBeVisible();
  expect(await app.calls(/clear_clips/)).toEqual([]);
  await page.getByRole("button", { name: "確定清除?" }).click();
  expect(await app.calls(/clear_clips/)).toEqual(["clear_clips"]);
});

test("釘選分頁拖曳排序:最後一個拖到最上面,放開時不會誤複製", async ({ app, page }) => {
  await app.open({ tab: "pins", pins });
  await app.show("button");
  await app.dragRow(".clip", 2, -2.6);
  expect(await app.calls(/reorder_pins|copy_clip/)).toEqual(['reorder_pins {"ids":[13,11,12]}']);
  await expect(page.locator(".clip-text").first()).toHaveText("git tag -a v1.0.0");
});

test("釘選分頁搜尋中停用拖曳", async ({ app, page }) => {
  await app.open({ tab: "pins", pins });
  await app.show("button");
  await page.locator(".search input").fill("信義");
  await expect(page.locator(".clip")).toHaveCount(1);
  await app.dragRow(".clip", 0, 2);
  expect(await app.calls(/reorder_pins/)).toEqual([]);
});

test("釘選分頁可直接手動新增與編輯,重複內容顯示錯誤並正常結束輸入狀態", async ({ app, page }) => {
  await app.open({ tab: "pins", pins });
  await app.show("leave");
  await page.getByRole("button", { name: "新增釘選" }).click();
  const textarea = page.locator(".pin-input");
  await expect(textarea).toBeFocused();
  // 重複內容應顯示錯誤
  await textarea.fill("您好,感謝來信!");
  await page.getByRole("button", { name: "新增", exact: true }).click();
  await expect(page.locator(".sc-error")).toContainText("已經在釘選裡了");
  // 新增成功
  await textarea.fill("統一編號 12345678");
  await textarea.press("Control+Enter");
  await expect(page.locator(".clip-text").last()).toHaveText("統一編號 12345678");
  // 編輯既有釘選
  await page.locator(".clip").nth(1).hover();
  await page.locator(".clip").nth(1).locator(".clip-btn.edit").click();
  await expect(page.locator(".pin-input")).toHaveValue("您好,感謝來信!");
  await page.locator(".pin-input").fill("您好,感謝來信,稍後回覆!");
  await page.getByRole("button", { name: "儲存", exact: true }).click();
  await expect(page.locator(".clip-text").nth(1)).toHaveText("您好,感謝來信,稍後回覆!");
  const focusCalls = await app.calls(/set_popup_focusable/);
  expect(focusCalls.at(-1)).toBe('set_popup_focusable {"focusable":false}');
});

test("釘選動態變數:可點快捷按鈕插入並即時預覽,儲存後顯示動態標籤且 hover 顯示展開結果", async ({ app, page }) => {
  await app.open({ tab: "pins", pins: [] });
  await app.show("button");
  await page.getByRole("button", { name: "新增釘選" }).click();
  const textarea = page.locator(".pin-input");
  await textarea.fill("日報 ");
  await page.getByRole("button", { name: "{{date}}", exact: true }).click();
  await expect(textarea).toHaveValue("日報 {{date}}");
  await expect(textarea).toBeFocused();
  await expect(page.locator(".pin-preview")).toContainText(/日報 \d{4}-\d{2}-\d{2}/);

  await page.getByRole("button", { name: "新增", exact: true }).click();
  await expect(page.locator(".clip-text")).toHaveText(["日報 {{date}}"]);
  await expect(page.locator(".clip-badge")).toHaveText(["動態"]);

  // hover 後預覽區應顯示展開後的日期結果
  await page.locator(".clip").first().hover();
  await expect(page.locator(".preview.is-open .preview-text")).toContainText(/日報 \d{4}-\d{2}-\d{2}/);
  await expect(page.locator(".preview.is-open .preview-name")).toContainText("動態變數預覽");
});

test("剪貼簿圖片紀錄:顯示縮圖與尺寸、無釘選鈕、點擊複製、hover 大圖預覽、搜尋「圖片」篩選與刪除", async ({ app, page }) => {
  await app.open({
    tab: "clips",
    clips: [
      { id: 101, kind: "image", text: "", width: 1280, height: 720, copiedMs: now() },
      { id: 102, kind: "text", text: "普通文字項目", copiedMs: now() - 60_000 },
    ],
  });
  await app.show("button");

  const imgCard = page.locator(".clip.is-image");
  await expect(imgCard).toHaveCount(1);
  await expect(imgCard.locator(".clip-meta")).toContainText("圖片 · 1280 × 720");
  await expect(imgCard.locator(".clip-btn.pin")).toHaveCount(0);
  await expect(imgCard.locator(".clip-btn.del")).toHaveCount(1);
  await expect(imgCard.locator("img")).toHaveAttribute("src", /thumb%3Aclip-101/);

  // hover 後預覽區顯示大圖與尺寸
  await imgCard.hover();
  await expect(page.locator(".preview.is-open img")).toHaveAttribute("src", /thumb%3Aclip-101\.l/);
  await expect(page.locator(".preview.is-open .preview-name")).toHaveText("剪貼簿圖片 · 1280 × 720");

  // 點擊複製圖片
  await imgCard.click();
  expect(await app.calls(/copy_clip/)).toEqual(['copy_clip {"id":101}']);
  await expect(imgCard.locator(".feedback")).toHaveText("已複製圖片");

  // 搜尋「圖片」可篩選出圖片並同步更新筆數
  await page.locator(".search input").fill("圖片");
  await expect(page.locator(".clip")).toHaveCount(1);
  await expect(page.locator(".search-row .count")).toHaveText("1 筆");

  // 刪除這張圖片紀錄
  await imgCard.hover();
  await imgCard.locator(".clip-btn.del").click();
  await expect(page.locator(".clip")).toHaveCount(0);
});

test("釘選個人自訂變數:即時帶入設定值預覽,未填寫的變數提示前往設定,hover 顯示展開結果", async ({ app, page }) => {
  await app.open({
    tab: "pins",
    pins: [],
    pinVars: { myName: "王小明", myPhone: "0912-345-678", customText01: "統編 12345678" },
  });
  await app.show("button");
  await page.getByRole("button", { name: "新增釘選" }).click();

  await page.getByRole("button", { name: "{{MyName}}", exact: true }).click();
  await page.locator(".pin-input").type(" / ");
  await page.getByRole("button", { name: "{{MyPhone}}", exact: true }).click();
  await page.locator(".pin-input").type(" / ");
  await page.getByRole("button", { name: "{{CustomText_01}}", exact: true }).click();
  await expect(page.locator(".pin-preview")).toContainText("王小明 / 0912-345-678 / 統編 12345678");
  await expect(page.locator(".pin-preview-warn")).toHaveCount(0);

  // 插入尚未在設定填寫的變數會出現「前往設定」提示並直達釘選變數頁籤
  await page.getByRole("button", { name: "{{MyEmail}}", exact: true }).click();
  await expect(page.locator(".pin-preview-warn")).toContainText("{{MyEmail}} 尚未填寫");
  await page.getByRole("button", { name: "前往設定" }).click();
  expect(await app.calls(/open_settings/)).toEqual(['open_settings {"tab":"vars"}']);

  await page.getByRole("button", { name: "新增", exact: true }).click();
  await expect(page.locator(".clip-badge")).toHaveText(["動態"]);
  await page.locator(".clip").first().hover();
  await expect(page.locator(".preview.is-open .preview-text")).toContainText("王小明 / 0912-345-678 / 統編 12345678");
});

test("釘選插入變數:游標停在文字中間插入後立即續打不會錯位", async ({ app, page }) => {
  await app.open({ tab: "pins", pins: [] });
  await app.show("button");
  await page.getByRole("button", { name: "新增釘選" }).click();
  const textarea = page.locator(".pin-input");
  await textarea.fill("收件人：結束");
  await textarea.evaluate((el: HTMLTextAreaElement) => {
    el.focus();
    el.setSelectionRange(4, 4);
  });
  await page.getByRole("button", { name: "{{MyName}}", exact: true }).click();
  await page.keyboard.type(" / ");
  await page.getByRole("button", { name: "{{MyPhone}}", exact: true }).click();
  await expect(textarea).toHaveValue("收件人：{{MyName}} / {{MyPhone}}結束");
});

test("剪貼簿圖片另存:可快速存到截圖資料夾,也可透過右鍵另存到自選路徑且對話框期間維持 hold", async ({ app, page }) => {
  await app.open({
    tab: "clips",
    clips: [{ id: 101, kind: "image", text: "", width: 1280, height: 720, copiedMs: now() }],
    saveDialogResult: "D:\\exports\\custom.png",
  });
  await app.show("leave");

  const imgCard = page.locator(".clip.is-image");
  await imgCard.hover();
  await imgCard.getByRole("button", { name: "存到截圖資料夾" }).click();
  await expect(page.locator(".toast")).toContainText("已存到截圖資料夾：clip_20261213_120000.png");
  expect(await app.calls(/save_clip_image_to_screenshots/)).toEqual(['save_clip_image_to_screenshots {"id":101}']);

  // 右鍵選單 → 另存圖片…
  await imgCard.click({ button: "right" });
  await page.locator(".ctx-menu").getByRole("menuitem", { name: "另存圖片…" }).click();
  await expect(page.locator(".toast")).toContainText("已另存圖片：custom.png");

  const calls = await app.calls(/set_popup_hold|plugin:dialog\|save|save_clip_image_as/);
  const holdOn = calls.indexOf('set_popup_hold {"hold":true}');
  const dialog = calls.findIndex((c) => c.startsWith("plugin:dialog|save"));
  const saveAs = calls.indexOf('save_clip_image_as {"id":101,"path":"D:\\\\exports\\\\custom.png"}');
  const holdOff = calls.lastIndexOf('set_popup_hold {"hold":false}');
  expect(holdOn).toBeGreaterThanOrEqual(0);
  expect(dialog).toBeGreaterThan(holdOn);
  expect(saveAs).toBeGreaterThan(dialog);
  expect(holdOff).toBeGreaterThan(saveAs);
});

test("剪貼簿圖片另存:在對話框按取消不會寫檔且會正確釋放 hold", async ({ app, page }) => {
  await app.open({
    tab: "clips",
    clips: [{ id: 102, kind: "image", text: "", width: 640, height: 480, copiedMs: now() }],
    saveDialogResult: null,
  });
  await app.show("leave");
  const imgCard = page.locator(".clip.is-image");
  await imgCard.hover();
  await imgCard.getByRole("button", { name: "另存圖片" }).click();

  expect(await app.calls(/save_clip_image_as/)).toEqual([]);
  const holdCalls = await app.calls(/set_popup_hold/);
  expect(holdCalls.at(-1)).toBe('set_popup_hold {"hold":false}');
});

