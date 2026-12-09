import { test, expect } from "./fixtures";

const shortcuts = [
  { id: 1, name: "專案資料", target: "C:\\Docs\\專案資料", kind: "folder" as const },
  { id: 2, name: "公司內網", target: "https://intra.example.com", kind: "url" as const },
  { id: 3, name: "月報.xlsx", target: "D:\\報表\\月報.xlsx", kind: "file" as const },
  { id: 4, name: "NAS 共用", target: "\\\\nas\\share", kind: "missing" as const },
];

test("新增捷徑:相對路徑顯示錯誤,帶引號的路徑可以新增", async ({ app, page }) => {
  await app.open({ tab: "shortcuts", shortcuts });
  await app.show("button");
  await page.locator(".sc-add").click();
  const input = page.locator(".sc-input").first();
  await input.fill("Documents\\報告");
  await input.press("Enter");
  await expect(page.locator(".sc-error")).toContainText("請輸入完整路徑");
  await input.fill('"C:\\Users\\me\\Desktop\\素材"');
  await input.press("Enter");
  await expect(page.locator(".sc-name").last()).toHaveText("素材");
});

test("回歸:用 Enter 送出後會結束輸入狀態(否則視窗會卡住不自動收起)", async ({ app, page }) => {
  await app.open({ tab: "shortcuts", shortcuts });
  await app.show("leave");
  await page.locator(".sc-add").click();
  await page.locator(".sc-input").first().fill("C:\\Work");
  await page.locator(".sc-input").first().press("Enter");
  await expect(page.locator(".sc-form")).toHaveCount(0);
  const focusCalls = await app.calls(/set_popup_focusable/);
  expect(focusCalls.at(-1)).toBe('set_popup_focusable {"focusable":false}');
});

test("點擊開啟捷徑", async ({ app, page }) => {
  await app.open({ tab: "shortcuts", shortcuts });
  await app.show("button");
  await page.locator(".sc-row").nth(1).click();
  expect(await app.calls(/open_shortcut/)).toEqual(['open_shortcut {"id":2}']);
});

test("拖曳排序:第 1 個拖到第 3 個下方,放開時不會開啟捷徑", async ({ app, page }) => {
  await app.open({ tab: "shortcuts", shortcuts });
  await app.show("button");
  await app.dragRow(".sc-row", 0, 2.3);
  expect(await app.calls(/reorder_shortcuts|open_shortcut/)).toEqual(['reorder_shortcuts {"ids":[2,3,1,4]}']);
  await expect(page.locator(".sc-name")).toHaveText(["公司內網", "月報.xlsx", "專案資料", "NAS 共用"]);
});

test("從檔案總管拖放資料夾進捷徑分頁即新增", async ({ app, page }) => {
  await app.open({ tab: "shortcuts", shortcuts: [] });
  await app.show("button");
  await app.emit("tauri://drag-enter", { paths: [] });
  await expect(page.locator(".sc-drop")).toBeVisible();
  await app.emit("tauri://drag-drop", { paths: ["C:\\Work\\A", "C:\\Work\\B"] });
  await expect(page.locator(".sc-name")).toHaveText(["A", "B"]);
  await expect(page.locator(".toast")).toContainText("已新增 2 個捷徑");
});

test("新增捷徑表單:可用「選擇資料夾…」帶入路徑,且原生對話框搶走焦點時不會關掉 hold", async ({ app, page }) => {
  await app.open({ tab: "shortcuts", shortcuts, dialogResult: "D:\\專案\\報表" });
  await app.show("leave");
  await page.locator(".sc-add").click();
  await page.getByRole("button", { name: "選擇資料夾…" }).click();
  await expect(page.locator(".sc-input").first()).toHaveValue("D:\\專案\\報表");
  const during = await app.calls(/plugin:dialog\|open|set_popup_hold/);
  expect(during).toContain('set_popup_hold {"hold":true}');
  expect(during.some((c) => c.startsWith("plugin:dialog|open") && c.includes('"directory":true'))).toBe(true);
  // 對話框開啟與選完期間不應出現 hold:false(否則「移開即關」會在選完前把視窗收起)
  const dialogIdx = during.findIndex((c) => c.startsWith("plugin:dialog|open"));
  expect(during.slice(dialogIdx)).not.toContain('set_popup_hold {"hold":false}');
  await page.getByRole("button", { name: "新增", exact: true }).click();
  await expect(page.locator(".sc-name").last()).toHaveText("報表");
  expect((await app.calls(/set_popup_hold/)).at(-1)).toBe('set_popup_hold {"hold":false}');
});
