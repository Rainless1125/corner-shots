import { test, expect, now } from "./fixtures";

const notes = [
  { id: 1, text: "會議重點\n下週三前交報告\n預算再確認", updatedMs: now() },
  { id: 2, text: "電話 02-1234-5678", updatedMs: now() - 60_000 },
  { id: 3, text: "待買清單\n咖啡豆", updatedMs: now() - 86_400_000 },
];

test("列表:第一行是標題,其餘是預覽", async ({ app, page }) => {
  await app.open({ tab: "notes", notes });
  await app.show("button");
  await expect(page.locator(".note-title")).toHaveText(["會議重點", "電話 02-1234-5678", "待買清單"]);
  await expect(page.locator(".note-card").first().locator(".note-preview")).toHaveText("下週三前交報告 預算再確認");
  await expect(page.locator(".count")).toHaveText("3 張");
});

test("新增便條:打字後自動儲存,回到列表看到新標題", async ({ app, page }) => {
  await app.open({ tab: "notes", notes });
  await app.show("button");
  await page.getByRole("button", { name: "新增便條" }).click();
  const editor = page.locator(".note-text");
  await expect(editor).toBeFocused();
  await editor.fill("採購單號\nPO-2026-1201");
  // 打字後自動儲存(不需要按存檔)
  await expect.poll(() => app.calls(/update_note/)).toContain('update_note {"id":1000,"text":"採購單號\\nPO-2026-1201"}');
  await page.getByRole("button", { name: "← 全部便條" }).click();
  await expect(page.locator(".note-title").first()).toHaveText("採購單號");
});

test("新增後什麼都沒寫就離開:空白便條自動刪除", async ({ app, page }) => {
  await app.open({ tab: "notes", notes });
  await app.show("button");
  await page.getByRole("button", { name: "新增便條" }).click();
  await page.getByRole("button", { name: "← 全部便條" }).click();
  await expect(page.locator(".note-card")).toHaveCount(3);
  expect(await app.calls(/discard_note_if_blank/)).toEqual(['discard_note_if_blank {"id":1000}']);
});

test("編輯中切到其他分頁或視窗收起,內容仍會存檔", async ({ app, page }) => {
  await app.open({ tab: "notes", notes });
  await app.show("button");
  await page.locator(".note-card").nth(1).click();
  await page.locator(".note-text").fill("電話 02-1234-5678\n分機 301");
  await page.getByRole("tab", { name: "截圖" }).click(); // 400ms 內就切走
  await expect.poll(() => app.calls(/update_note/)).toContain('update_note {"id":2,"text":"電話 02-1234-5678\\n分機 301"}');
});

test("回歸:離開編輯畫面會結束輸入狀態(否則視窗會卡住不自動收起)", async ({ app, page }) => {
  await app.open({ tab: "notes", notes });
  await app.show("leave");
  await page.locator(".note-card").first().click();
  await expect(page.locator(".note-text")).toBeFocused();
  await page.locator(".note-text").press("Escape");
  await expect(page.locator(".note-editor")).toHaveCount(0);
  const focusCalls = await app.calls(/set_popup_focusable/);
  expect(focusCalls).toContain('set_popup_focusable {"focusable":true}');
  expect(focusCalls.at(-1)).toBe('set_popup_focusable {"focusable":false}');
});

test("刪除需要按兩次", async ({ app, page }) => {
  await app.open({ tab: "notes", notes });
  await app.show("button");
  await page.locator(".note-card").first().click();
  await page.getByRole("button", { name: "刪除" }).click();
  expect(await app.calls(/delete_note/)).toEqual([]);
  await page.getByRole("button", { name: "確定刪除?" }).click();
  expect(await app.calls(/delete_note/)).toEqual(['delete_note {"id":1}']);
  await expect(page.locator(".note-card")).toHaveCount(2);
});

test("拖曳排序;搜尋可找到內文", async ({ app, page }) => {
  await app.open({ tab: "notes", notes });
  await app.show("button");
  await app.dragRow(".note-card", 2, -2.6);
  expect(await app.calls(/reorder_notes/)).toEqual(['reorder_notes {"ids":[3,1,2]}']);
  await page.locator(".search input").fill("咖啡");
  await expect(page.locator(".note-title")).toHaveText(["待買清單"]);
});

test("編輯畫面頂部「複製全文」:空白便條停用;剛改完會先存檔再複製,且編輯中隱藏搜尋列", async ({ app, page }) => {
  await app.open({ tab: "notes", notes });
  await app.show("button");
  await expect(page.locator(".search-row")).toHaveCount(1);
  await page.getByRole("button", { name: "新增便條" }).click();
  await expect(page.locator(".search-row")).toHaveCount(0);
  const copyBtn = page.getByRole("button", { name: "複製全文" });
  await expect(copyBtn).toBeDisabled();
  await page.locator(".note-text").fill("快速筆記\n待寄出");
  await expect(copyBtn).toBeEnabled();
  await copyBtn.click(); // 400ms 內立刻按複製
  const calls = await app.calls(/update_note|copy_note/);
  expect(calls).toEqual([
    'update_note {"id":1000,"text":"快速筆記\\n待寄出"}',
    'copy_note {"id":1000}',
  ]);
  await expect(page.locator(".toast")).toHaveText("已複製全文");
  await page.getByRole("button", { name: "← 全部便條" }).click();
  await expect(page.locator(".search-row")).toHaveCount(1);
});
