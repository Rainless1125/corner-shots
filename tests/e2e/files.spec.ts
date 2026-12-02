import { test, expect, now } from "./fixtures";

const files = [
  { id: 11, path: "C:\\P\\企劃書.docx", name: "企劃書.docx", dir: "C:\\P", isDir: false, exists: true, copiedMs: now() },
  { id: 12, path: "D:\\R\\營收.xlsx", name: "營收.xlsx", dir: "D:\\R", isDir: false, exists: true, copiedMs: now() },
  { id: 13, path: "C:\\D\\合約.pdf", name: "合約.pdf", dir: "C:\\D", isDir: false, exists: true, copiedMs: now() },
  { id: 14, path: "C:\\U\\素材", name: "素材", dir: "C:\\U", isDir: true, exists: true, copiedMs: now() },
  { id: 15, path: "C:\\T\\舊檔.txt", name: "舊檔.txt", dir: "C:\\T", isDir: false, exists: false, copiedMs: now() - 86_400_000 },
];

test("勾選後複製:依清單順序送出,已不存在的檔案無法勾選", async ({ app, page }) => {
  await app.open({ tab: "files", files });
  await app.show("button");
  const rows = page.locator(".file-row");
  await rows.nth(2).click();
  await rows.nth(0).click();
  await rows.nth(4).click(); // 已不存在
  await expect(page.locator(".file-row.is-selected")).toHaveCount(2);
  await page.locator(".file-bar .primary").click();
  expect(await app.calls(/copy_files/)).toEqual(['copy_files {"ids":[11,13]}']);
  await expect(page.locator(".toast")).toContainText("已複製 2 個項目");
});

test("拖曳已勾選的項目會帶走全部勾選;未勾選的只帶走自己", async ({ app, page }) => {
  await app.open({ tab: "files", files });
  await app.show("button");
  const rows = page.locator(".file-row");
  await rows.nth(0).click();
  await rows.nth(2).click();
  await app.dragRow(".file-row", 0, 0.8);
  await app.dragRow(".file-row", 1, 0.8);
  expect(await app.calls(/start_drag_files/)).toEqual([
    'start_drag_files {"ids":[11,13]}',
    'start_drag_files {"ids":[12]}',
  ]);
});

test("右鍵選單:「複製已選的 N 個」只在該列已勾選時出現;不存在的只能移除", async ({ app, page }) => {
  await app.open({ tab: "files", files });
  await app.show("button");
  const rows = page.locator(".file-row");
  await rows.nth(0).click();
  await rows.nth(2).click();
  const labels = () => page.locator(".ctx-item").allInnerTexts();

  await rows.nth(0).click({ button: "right" });
  expect((await labels())[0]).toContain("複製已選的 2 個");
  await page.mouse.click(5, 5);
  await rows.nth(1).click({ button: "right" });
  expect((await labels()).join()).not.toContain("複製已選的");
  await page.mouse.click(5, 5);
  await rows.nth(3).click({ button: "right" });
  expect((await labels()).join()).toContain("開啟資料夾");
  await page.mouse.click(5, 5);
  await rows.nth(4).click({ button: "right" });
  expect(await labels()).toHaveLength(1);
});
