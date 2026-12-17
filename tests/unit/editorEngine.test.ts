import test from "node:test";
import assert from "node:assert/strict";
import {
  BEAUTIFY_PRESETS,
  annotationBounds,
  annotationHandles,
  computeFrameLayout,
  fitCropToRatio,
  hasStampBadge,
  hasTextBg,
  hitTestAnnotation,
  hitTestCropCorner,
  hitTestHandle,
  isFullCrop,
  isMeaningfulAnnotation,
  nextStepNumber,
  normalizeBox,
  normalizeCropDrag,
  pixelateRegion,
  resizeAnnotation,
  resizeCropBox,
  snapLinePoint,
  snapRectEnd,
  stampSizePx,
  translateAnnotation,
  translateCropBox,
  type Annotation,
} from "../../src/lib/editorEngine.ts";
import {
  QUICK_STAMP_IDS,
  STAMP_CATEGORIES,
  STAMP_ICONS,
  getStampIcon,
  isStampIconId,
} from "../../src/lib/stampIcons.ts";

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

test("選取命中測試:框內的步驟圓點優先命中,點空白處可選中包住它的紅框,控制點獨立命中", () => {
  const step: Annotation = { kind: "step", x: 100, y: 100, num: 1, color: "#EF4444", size: "md" };
  const bigRect: Annotation = { kind: "rect", x: 40, y: 40, w: 200, h: 140, color: "#EF4444", size: "md" };
  const arrow: Annotation = { kind: "arrow", x1: 300, y1: 50, x2: 400, y2: 50, color: "#3B82F6", size: "md" };
  // 故意把紅框放在步驟編號上層,驗證空心紅框仍讓框內編號可被點選
  const list: Annotation[] = [step, bigRect, arrow];

  assert.equal(hitTestAnnotation(list, 100, 100, 1), 0); // 命中框內編號
  assert.equal(hitTestAnnotation(list, 40, 100, 1), 1);  // 命中紅框左邊框
  assert.equal(hitTestAnnotation(list, 180, 120, 1), 1); // 紅框內空白處(第二輪)命中紅框
  assert.equal(hitTestAnnotation(list, 350, 52, 1), 2);  // 命中箭頭線段
  assert.equal(hitTestAnnotation(list, 500, 500, 1), null);

  assert.equal(hitTestHandle(bigRect, 40, 40, 1), "nw");
  assert.equal(hitTestHandle(bigRect, 240, 180, 1), "se");
  assert.equal(hitTestHandle(arrow, 300, 50, 1), "start");
  assert.equal(hitTestHandle(arrow, 400, 50, 1), "end");
});

test("移動與縮放標註:限制在原圖範圍內並支援箭頭端點拖曳", () => {
  const rect: Annotation = { kind: "rect", x: 100, y: 100, w: 80, h: 60, color: "#EF4444", size: "md" };
  const moved = translateAnnotation(rect, 500, -200, 400, 300, 1);
  assert.deepEqual(moved, { ...rect, x: 320, y: 0 });

  const resized = resizeAnnotation(rect, "se", 260, 220, 400, 300, false);
  assert.deepEqual(resized, { ...rect, x: 100, y: 100, w: 160, h: 120 });

  const arrow: Annotation = { kind: "arrow", x1: 50, y1: 50, x2: 150, y2: 50, color: "#EF4444", size: "md" };
  const movedArrow = translateAnnotation(arrow, 300, 20, 400, 300, 1);
  assert.deepEqual(movedArrow, { ...arrow, x1: 300, y1: 70, x2: 400, y2: 70 });

  const resizedArrow = resizeAnnotation(arrow, "end", 150, 145, 400, 300, true);
  assert.equal(resizedArrow.kind, "arrow");
  if (resizedArrow.kind === "arrow") {
    assert.ok(Math.abs((resizedArrow.x2 - 50) - (resizedArrow.y2 - 50)) < 0.01);
  }
});

test("文字標註底色開關:預設為有底色,無底色純文字使用更緊湊包圍框並維持正確命中", () => {
  const legacy: Extract<Annotation, { kind: "text" }> = { kind: "text", x: 50, y: 60, text: "標題", color: "#EF4444", size: "md" };
  const withBg: Extract<Annotation, { kind: "text" }> = { ...legacy, bg: true };
  const plain: Extract<Annotation, { kind: "text" }> = { ...legacy, bg: false };

  assert.equal(hasTextBg(legacy), true);
  assert.equal(hasTextBg(withBg), true);
  assert.equal(hasTextBg(plain), false);

  const bPill = annotationBounds(withBg, 1);
  const bPlain = annotationBounds(plain, 1);
  assert.ok(bPlain.w < bPill.w && bPlain.h < bPill.h);
  assert.equal(hitTestAnnotation([plain], plain.x + bPlain.w / 2, plain.y + bPlain.h / 2, 1), 0);
});

test("非破壞性裁切計算:比例鎖定置中、邊界裁切、四角縮放、拖移與整圖判斷", () => {
  // 800×500 原圖套用 1:1 比例 → 置中 500×500
  const sq = fitCropToRatio(800, 500, 1);
  assert.deepEqual(sq, { x: 150, y: 0, w: 500, h: 500 });
  assert.equal(isFullCrop(sq, 800, 500), false);
  assert.equal(isFullCrop(null, 800, 500), true);
  assert.equal(isFullCrop({ x: 0, y: 0, w: 800, h: 500 }, 800, 500), true);

  // 800×500 原圖套用 16:9 → 800×450 置中
  const wide = fitCropToRatio(800, 500, 16 / 9);
  assert.deepEqual(wide, { x: 0, y: 25, w: 800, h: 450 });

  // 鎖定 1:1 從 (700, 100) 往右下拉超過邊界,必須限制在原圖內並維持 1:1
  const clamped = normalizeCropDrag(700, 100, 900, 400, 800, 500, 1);
  assert.deepEqual(clamped, { x: 700, y: 100, w: 100, h: 100 });

  // 四角命中與拖曳縮放
  assert.equal(hitTestCropCorner(sq, 150, 0, 1), "nw");
  assert.equal(hitTestCropCorner(sq, 650, 500, 1), "se");
  assert.equal(hitTestCropCorner(sq, 400, 250, 1), null);

  const shrunk = resizeCropBox(sq, "se", 450, 300, 800, 500, 1);
  assert.deepEqual(shrunk, { x: 150, y: 0, w: 300, h: 300 });
  // 拉得過小(< MIN_CROP_SIZE)時保持原框不消失
  assert.deepEqual(resizeCropBox(sq, "se", 155, 5, 800, 500, 1), sq);

  // 拖移裁切框不超出原圖邊界
  const shifted = translateCropBox(shrunk, 900, 900, 800, 500);
  assert.deepEqual(shifted, { x: 500, y: 200, w: 300, h: 300 });
});

test("聚光燈標註:支援誤觸過濾、內層編號優先選取、邊框／內部選取、移動與縮放", () => {
  const tiny: Annotation = { kind: "spotlight", x: 10, y: 10, w: 3, h: 3 };
  const spot: Annotation = { kind: "spotlight", x: 80, y: 60, w: 240, h: 160 };
  const step: Annotation = { kind: "step", x: 160, y: 120, num: 1, color: "#1D4ED8", size: "md" };

  assert.equal(isMeaningfulAnnotation(tiny, 1), false);
  assert.equal(isMeaningfulAnnotation(spot, 1), true);
  assert.equal(annotationHandles(spot).length, 4);

  // 即使聚光燈排在步驟編號後面,點到框內的步驟編號仍優先選中編號;點聚光燈邊框或空白處才選中聚光燈
  const list: Annotation[] = [step, spot];
  assert.equal(hitTestAnnotation(list, 160, 120, 1), 0); // 框內步驟圓點
  assert.equal(hitTestAnnotation(list, 80, 140, 1), 1);  // 聚光燈左邊框
  assert.equal(hitTestAnnotation(list, 260, 180, 1), 1); // 聚光燈內部空白處
  assert.equal(hitTestAnnotation(list, 20, 20, 1), null);

  const moved = translateAnnotation(spot, 600, -100, 400, 300, 1);
  assert.deepEqual(moved, { kind: "spotlight", x: 160, y: 0, w: 240, h: 160 });

  const resized = resizeAnnotation(spot, "se", 360, 260, 400, 300, false);
  assert.deepEqual(resized, { kind: "spotlight", x: 80, y: 60, w: 280, h: 200 });
});

test("常用辦公圖示庫:共 32 種無重複純向量圖示、4 分類完整且皆具繪製路徑", () => {
  assert.equal(STAMP_CATEGORIES.length, 4);
  assert.equal(STAMP_ICONS.length, 32);
  assert.equal(QUICK_STAMP_IDS.length, 8);

  const ids = new Set<string>();
  for (const icon of STAMP_ICONS) {
    assert.ok(!ids.has(icon.id), `duplicate icon id: ${icon.id}`);
    ids.add(icon.id);
    assert.ok(icon.label.length > 0);
    assert.equal(isStampIconId(icon.id), true);
    assert.equal(getStampIcon(icon.id).id, icon.id);
    const prims = (icon.strokes?.length ?? 0) + (icon.fills?.length ?? 0) + (icon.dots?.length ?? 0);
    assert.ok(prims > 0, `icon ${icon.id} must have vector paths`);
  }
  for (const q of QUICK_STAMP_IDS) {
    assert.equal(isStampIconId(q), true);
  }
  assert.equal(isStampIconId("not-exist"), false);
});

test("圖示標註:支援初始尺寸、四角等比縮放、優先命中與原圖邊界限制", () => {
  const sSm = stampSizePx("sm", 1);
  const sMd = stampSizePx("md", 1);
  const sLg = stampSizePx("lg", 1);
  assert.ok(sSm < sMd && sMd < sLg);

  const stamp: Extract<Annotation, { kind: "stamp" }> = {
    kind: "stamp",
    icon: "check",
    x: 150,
    y: 120,
    size: 40,
    color: "#22C55E",
  };
  assert.equal(hasStampBadge(stamp), false);
  assert.equal(hasStampBadge({ ...stamp, badge: true }), true);
  assert.equal(isMeaningfulAnnotation(stamp, 1), true);
  assert.deepEqual(annotationBounds(stamp, 1), { x: 130, y: 100, w: 40, h: 40 });
  assert.equal(annotationHandles(stamp).length, 4);

  // 即使在空心紅框內且排在紅框下面,仍優先命中圖示
  const bigRect: Annotation = { kind: "rect", x: 50, y: 50, w: 250, h: 200, color: "#EF4444", size: "md" };
  assert.equal(hitTestAnnotation([stamp, bigRect], 150, 120, 1), 0);

  // 移動限制在原圖邊界內
  const moved = translateAnnotation(stamp, 500, -500, 400, 300, 1);
  assert.deepEqual(moved, { ...stamp, x: 380, y: 20 });

  // 拖曳右下角等比放大(nw 錨點在 130,100;拉到 210,180 → 邊長 80,中心 170,140)
  const grown = resizeAnnotation(stamp, "se", 210, 180, 400, 300, false);
  assert.equal(grown.kind, "stamp");
  if (grown.kind === "stamp") {
    assert.equal(grown.size, 80);
    assert.equal(grown.x, 170);
    assert.equal(grown.y, 140);
  }
});
