import test from "node:test";
import assert from "node:assert/strict";
import {
  BEAUTIFY_PRESETS,
  computeFrameLayout,
  isMeaningfulAnnotation,
  nextStepNumber,
  normalizeBox,
  pixelateRegion,
  snapLinePoint,
  snapRectEnd,
  type Annotation,
} from "../../src/lib/editorEngine.ts";

test("簡報外框尺寸計算:原圖保持原尺寸,套用外框依圖片大小等比縮放留白與圓角", () => {
  const none = BEAUTIFY_PRESETS.find((p) => p.id === "none")!.config;
  const r0 = computeFrameLayout(1280, 720, none);
  assert.equal(r0.outW, 1280);
  assert.equal(r0.outH, 720);
  assert.equal(r0.imgX, 0);
  assert.equal(r0.radiusPx, 0);

  const floatAlpha = BEAUTIFY_PRESETS.find((p) => p.id === "float-alpha")!.config;
  const r1 = computeFrameLayout(1280, 720, floatAlpha);
  assert.equal(r1.scale, 1);
  assert.equal(r1.padPx, 32);
  assert.equal(r1.outW, 1280 + 64);
  assert.equal(r1.outH, 720 + 64);
  assert.equal(r1.radiusPx, 14);

  // 極小圖圓角不超過短邊一半
  const tiny = computeFrameLayout(20, 16, floatAlpha);
  assert.ok(tiny.radiusPx <= 8);
});

test("Shift 鎖定角度與正方形,並正確正規化裁切到圖片範圍", () => {
  const horiz = snapLinePoint(100, 100, 200, 112, true);
  assert.ok(Math.abs(horiz.y - 100) < 0.01);
  assert.ok(horiz.x > 190);

  const diag = snapLinePoint(100, 100, 195, 205, true);
  assert.ok(Math.abs((diag.x - 100) - (diag.y - 100)) < 0.01);

  const sq = snapRectEnd(50, 50, 10, 30, true);
  assert.deepEqual(sq, { x: 10, y: 10 });

  const box = normalizeBox(120, 80, -20, 300, 100, 100);
  assert.deepEqual(box, { x: 0, y: 80, w: 100, h: 20 });
});

test("步驟編號自動遞增與誤觸過濾", () => {
  const items: Annotation[] = [
    { kind: "rect", x: 10, y: 10, w: 80, h: 40, color: "#EF4444", size: "md" },
    { kind: "step", x: 50, y: 50, num: 1, color: "#EF4444", size: "md" },
    { kind: "step", x: 90, y: 50, num: 2, color: "#EF4444", size: "md" },
  ];
  assert.equal(nextStepNumber([]), 1);
  assert.equal(nextStepNumber(items), 3);
  assert.equal(nextStepNumber(items.slice(0, 2)), 2);

  assert.equal(isMeaningfulAnnotation({ kind: "rect", x: 0, y: 0, w: 2, h: 2, color: "#EF4444", size: "md" }, 1), false);
  assert.equal(isMeaningfulAnnotation({ kind: "rect", x: 0, y: 0, w: 20, h: 12, color: "#EF4444", size: "md" }, 1), true);
  assert.equal(isMeaningfulAnnotation({ kind: "arrow", x1: 0, y1: 0, x2: 3, y2: 3, color: "#EF4444", size: "md" }, 1), false);
  assert.equal(isMeaningfulAnnotation({ kind: "text", x: 10, y: 10, text: "   ", color: "#EF4444", size: "md" }, 1), false);
  assert.equal(isMeaningfulAnnotation({ kind: "text", x: 10, y: 10, text: "重點", color: "#EF4444", size: "md" }, 1), true);
});

test("馬賽克區塊平均:將同區塊像素平均成單色,不可逆遮蔽原圖細節", () => {
  // 2x2 像素:紅(200,0,0) + 藍(0,0,200) + 黑(0,0,0) + 白(200,200,200) → 平均 (100,50,100,255)
  const buf = new Uint8ClampedArray([
    200, 0, 0, 255,
    0, 0, 200, 255,
    0, 0, 0, 255,
    200, 200, 200, 255,
  ]);
  pixelateRegion(buf, 2, 2, 2);
  for (let i = 0; i < 4; i++) {
    assert.deepEqual(Array.from(buf.slice(i * 4, i * 4 + 4)), [100, 50, 100, 255]);
  }
});
