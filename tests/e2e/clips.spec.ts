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
