import { test, expect } from "./fixtures";

const LATEST = "https://api.github.com/repos/Rainless1125/corner-shots/releases/latest";
const release = (tag: string) => ({
  tag_name: tag,
  html_url: `https://github.com/Rainless1125/corner-shots/releases/tag/${tag}`,
  published_at: "2026-12-05T08:00:00Z",
  assets: [{ name: `corner-shots-${tag}-windows.zip`, browser_download_url: `https://github.com/Rainless1125/corner-shots/releases/download/${tag}/corner-shots-${tag}-windows.zip` }],
});

test("快捷鍵錄製:只有 Shift 會被拒絕;合法組合正確錄製,並在錄製前後暫停/恢復快捷鍵", async ({ app, page }) => {
  await app.open({}, "/?view=settings");
  await page.getByRole("tab", { name: "快捷鍵" }).click();
  const card = page.locator(".card", { has: page.getByRole("heading", { name: "全域快捷鍵", exact: true }) });
  const rec = card.getByRole("button", { name: "視窗快捷鍵" });
  await card.locator('input[role="switch"]').nth(0).click();
  await rec.click();
  await page.keyboard.press("Shift+KeyA");
  await expect(card.locator(".msg.error")).toContainText("至少要包含 Ctrl、Alt 或 Win");
  await page.keyboard.press("Control+Alt+KeyK");
  await expect(rec).toHaveText("Ctrl + Alt + K");
  expect(await app.calls(/hotkey/)).toEqual(["suspend_hotkey", "resume_hotkey"]);
});

test("工具直達快捷鍵:可獨立開啟並錄製螢幕取字與螢幕取色快捷鍵,切換錄製不重複暫停", async ({ app, page }) => {
  await app.open({}, "/?view=settings");
  await page.getByRole("tab", { name: "快捷鍵" }).click();
  const card = page.locator(".card", { has: page.getByRole("heading", { name: "全域快捷鍵", exact: true }) });
  const ocrRec = card.getByRole("button", { name: "螢幕取字快捷鍵" });
  const colorRec = card.getByRole("button", { name: "螢幕取色快捷鍵" });
  await expect(ocrRec).toBeDisabled();
  await expect(colorRec).toBeDisabled();

  await card.locator('input[role="switch"]').nth(1).click();
  await card.locator('input[role="switch"]').nth(2).click();
  await expect(ocrRec).toBeEnabled();
  await expect(colorRec).toBeEnabled();

  // 先點取字錄製再直接改點取色錄製:只暫停一次,完成後恢復一次
  await ocrRec.click();
  await colorRec.click();
  await page.keyboard.press("Control+Shift+KeyP");
  await expect(colorRec).toHaveText("Ctrl + Shift + P");
  expect(await app.calls(/hotkey/)).toEqual(["suspend_hotkey", "resume_hotkey"]);

  await page.getByRole("button", { name: "儲存" }).click();
  const [save] = await app.calls(/save_settings/);
  expect(save).toContain('"ocrEnabled":true');
  expect(save).toContain('"ocrKeys":"Ctrl+Alt+KeyO"');
  expect(save).toContain('"colorEnabled":true');
  expect(save).toContain('"colorKeys":"Ctrl+Shift+KeyP"');
});

test("儲存設定:送出關閉方式與快捷鍵", async ({ app, page }) => {
  await app.open({}, "/?view=settings");
  await page.locator(".seg button", { hasText: "點選 × 關閉" }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  const [save] = await app.calls(/save_settings/);
  expect(save).toContain('"popup":{"closeMode":"button"}');
  expect(save).toContain('"hotkey":{"enabled":false,"keys":"Ctrl+Alt+Space","ocrEnabled":false,"ocrKeys":"Ctrl+Alt+KeyO","colorEnabled":false,"colorKeys":"Ctrl+Alt+KeyC"}');
});

test("停用熱角與全螢幕暫停開關:關閉熱角時停用子選項並保留角落選擇,還原預設全部恢復", async ({ app, page }) => {
  await app.open({}, "/?view=settings");
  const card = page.locator(".card", { has: page.getByRole("heading", { name: "觸發角落", exact: true }) });
  const toggle = card.locator('input[role="switch"]').nth(0);
  const skipFs = card.locator('input[role="switch"]').nth(1);
  const sliders = card.locator('input[type="range"]');

  await expect(toggle).toBeChecked();
  await expect(skipFs).toBeChecked();
  await expect(skipFs).toBeEnabled();
  await expect(sliders.nth(0)).toBeEnabled();
  await expect(sliders.nth(1)).toBeEnabled();

  // 可單獨關閉「全螢幕程式時暫停熱角」
  await skipFs.click();
  await expect(skipFs).not.toBeChecked();

  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(skipFs).toBeDisabled();
  await expect(sliders.nth(0)).toBeDisabled();
  await expect(sliders.nth(1)).toBeDisabled();

  // 關閉熱角時仍可選擇快捷鍵/系統匣叫出視窗的位置
  await card.getByRole("radio", { name: "左上" }).click();
  await page.getByRole("button", { name: "儲存" }).click();
  const [save] = await app.calls(/save_settings/);
  expect(save).toContain('"hotCorner":{"enabled":false,"skipFullscreen":false,"corner":"top-left","edgePx":5,"dwellMs":250}');

  // 還原預設會重新開啟熱角與全螢幕暫停並恢復右下角
  await page.getByRole("button", { name: "還原預設" }).click();
  await expect(toggle).toBeChecked();
  await expect(skipFs).toBeChecked();
  await expect(skipFs).toBeEnabled();
  await expect(sliders.nth(0)).toBeEnabled();
  await expect(card.getByRole("radio", { name: "右下" })).toHaveAttribute("aria-checked", "true");
});

test("沒按「檢查更新」時不會連網", async ({ app, page }) => {
  const external: string[] = [];
  page.on("request", (r) => { if (!r.url().startsWith("http://localhost") && !r.url().startsWith("data:")) external.push(r.url()); });
  await app.open({}, "/?view=settings");
  await page.waitForTimeout(800);
  await page.goto("/");
  await page.waitForTimeout(800);
  expect(external).toEqual([]);
});

for (const [name, handler, expected] of [
  ["有新版本", (r: any) => r.fulfill({ json: release("v9.9.9") }), "有新版本 v9.9.9"],
  ["已是最新", (r: any) => r.fulfill({ json: release("v0.7.0") }), "已是最新版本"],
  ["私人倉庫或未發佈(404)", (r: any) => r.fulfill({ status: 404, json: { message: "Not Found" } }), "找不到版本資訊"],
  ["連不上 GitHub", (r: any) => r.abort("connectionrefused"), "無法連線到 GitHub"],
] as const) {
  test(`檢查更新:${name}`, async ({ app, page }) => {
    await page.route(LATEST, handler);
    await app.open({ version: "0.7.0" }, "/?view=settings");
    await page.getByRole("tab", { name: "備份與更新" }).click();
    await page.getByRole("button", { name: "檢查更新" }).click();
    await expect(page.locator(".card", { hasText: "關於與更新" })).toContainText(expected);
  });
}

test("有新版本時,「下載 zip」只開啟本專案的 zip 下載網址", async ({ app, page }) => {
  await page.route(LATEST, (r) => r.fulfill({ json: release("v9.9.9") }));
  await app.open({ version: "0.7.0" }, "/?view=settings&check=1"); // 從系統匣開啟時自動切到備份與更新並檢查
  await expect(page.getByRole("tab", { name: "備份與更新" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "下載 zip" }).click();
  expect(await app.calls(/open_project_url/)).toEqual([
    'open_project_url {"url":"https://github.com/Rainless1125/corner-shots/releases/download/v9.9.9/corner-shots-v9.9.9-windows.zip"}',
  ]);
});

test("主視窗切換主題時,開啟中的設定視窗會即時同步", async ({ app, page }) => {
  await app.open({}, "/?view=settings");
  await app.emit("theme-changed", false);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await app.emit("theme-changed", true);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("釘選自訂變數:可設定姓名/電話/Email/地址與三組自訂文字,還原預設不會清空個人內容", async ({ app, page }) => {
  await app.open({}, "/?view=settings&tab=vars");
  await expect(page.getByRole("tab", { name: "釘選變數" })).toHaveAttribute("aria-selected", "true");
  const card = page.locator(".card", { has: page.getByRole("heading", { name: "釘選自訂變數", exact: true }) });
  await card.getByLabel(/MyName/).fill("王小明");
  await card.getByLabel(/MyPhone/).fill("0912-345-678");
  await card.getByLabel(/MyEmail/).fill("ming@example.com");
  await card.getByLabel(/MyAddress/).fill("台北市信義區 1 號");
  await card.getByLabel(/CustomText_01/).fill("統編 12345678");
  await card.getByLabel(/CustomText_02/).fill("第二組內容");
  await card.getByLabel(/CustomText_03/).fill("第三組內容");

  // 還原預設應保留個人自訂變數
  await page.getByRole("button", { name: "還原預設" }).click();
  await expect(card.getByLabel(/MyName/)).toHaveValue("王小明");

  await page.getByRole("button", { name: "儲存" }).click();
  const [save] = await app.calls(/save_settings/);
  expect(save).toContain('"myName":"王小明"');
  expect(save).toContain('"myPhone":"0912-345-678"');
  expect(save).toContain('"myEmail":"ming@example.com"');
  expect(save).toContain('"myAddress":"台北市信義區 1 號"');
  expect(save).toContain('"customText01":"統編 12345678"');
  expect(save).toContain('"customText02":"第二組內容"');
  expect(save).toContain('"customText03":"第三組內容"');
});

test("設定分類頁籤:錄製快捷鍵中切換頁籤會自動恢復快捷鍵,並支援事件切換頁籤", async ({ app, page }) => {
  await app.open({}, "/?view=settings");
  await page.getByRole("tab", { name: "快捷鍵" }).click();
  const card = page.locator(".card", { has: page.getByRole("heading", { name: "全域快捷鍵", exact: true }) });
  await card.locator('input[role="switch"]').nth(0).click();
  await card.getByRole("button", { name: "視窗快捷鍵" }).click();

  // 錄製中直接切換到其他頁籤應自動呼叫 resume_hotkey
  await page.getByRole("tab", { name: "一般" }).click();
  expect(await app.calls(/hotkey/)).toEqual(["suspend_hotkey", "resume_hotkey"]);

  // 收到 settings-tab 事件會切到對應頁籤
  await app.emit("settings-tab", "vars");
  await expect(page.getByRole("tab", { name: "釘選變數" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "釘選自訂變數", exact: true })).toBeVisible();
});

test("備份與還原:可匯出單檔備份,匯入前顯示確認並重新載入還原後的設定與衝突提示", async ({ app, page }) => {
  await app.open(
    {
      pins: [{ id: 1, text: "常用文字", copiedMs: Date.now() }],
      shortcuts: [{ id: 2, name: "專案", target: "C:\\proj", kind: "folder" }],
      notes: [{ id: 3, text: "便條 1", updatedMs: Date.now() }],
      palettes: [{ id: 4, name: "公司主色", colors: [{ hex: "#1D4ED8", name: "主藍", r: 29, g: 78, b: 216 }] }],
      saveDialogResult: "D:\\backup\\corner-shots-backup.json",
      dialogResult: "D:\\backup\\corner-shots-backup.json",
      importResult: {
        pins: 4,
        shortcuts: 2,
        notes: 5,
        palettes: 3,
        hotkeyWarning: "Ctrl+Alt+KeyO 已被其他程式占用",
        settings: {
          pinVars: {
            myName: "還原後姓名", myPhone: "", myEmail: "", myAddress: "",
            customText01: "", customText02: "", customText03: "",
          },
        },
      },
    },
    "/?view=settings&tab=backup",
  );

  const card = page.locator(".card", { has: page.getByRole("heading", { name: "備份與還原", exact: true }) });
  await card.getByRole("button", { name: "匯出備份…" }).click();
  expect(await app.calls(/export_backup/)).toEqual(['export_backup {"path":"D:\\\\backup\\\\corner-shots-backup.json"}']);
  await expect(card.locator(".backup-msg.ok")).toContainText("已匯出備份(釘選 1 筆、捷徑 1 個、便條 1 張、色票 1 組)");

  // 點「匯入還原…」先出現確認列,按取消不匯入
  await card.getByRole("button", { name: "匯入還原…" }).click();
  await expect(card.locator(".backup-confirm")).toContainText("corner-shots-backup.json");
  await card.getByRole("button", { name: "取消" }).click();
  await expect(card.locator(".backup-confirm")).toHaveCount(0);
  expect(await app.calls(/import_backup/)).toEqual([]);

  // 再次選擇並按「確定還原」
  await card.getByRole("button", { name: "匯入還原…" }).click();
  await card.getByRole("button", { name: "確定還原" }).click();
  expect(await app.calls(/import_backup/)).toEqual(['import_backup {"path":"D:\\\\backup\\\\corner-shots-backup.json"}']);
  await expect(card.locator(".backup-msg.warn")).toContainText("已還原備份(釘選 4 筆、捷徑 2 個、便條 5 張、色票 3 組)");
  await expect(card.locator(".backup-msg.warn")).toContainText("Ctrl+Alt+KeyO 已被其他程式占用");

  // 切到釘選變數頁籤確認設定已重新載入
  await page.getByRole("tab", { name: "釘選變數" }).click();
  await expect(page.getByLabel(/MyName/)).toHaveValue("還原後姓名");
});
