/**
 * 圖片標註與簡報美化的純邏輯與 Canvas 繪製引擎。
 * 所有座標皆儲存在「原圖像素空間」，確保切換外框、圓角、留白或背景時標註完全不會位移。
 */

import { parseHex, relativeLuminance } from "./colorPalette.ts";
import { getStampIcon, type StampIconId } from "./stampIcons.ts";

export type ToolId = "select" | "rect" | "arrow" | "mosaic" | "step" | "highlight" | "spotlight" | "text" | "stamp" | "crop";
export type StrokeSize = "sm" | "md" | "lg";
export type BgStyle = "transparent" | "white" | "soft-gray" | "slate-blue" | "warm-sunset" | "midnight";
export type PresetId = "none" | "white-card" | "float-alpha" | "biz-blue" | "dark-card" | "custom";
export type HandleId = "nw" | "ne" | "sw" | "se" | "start" | "end";
export type CropCorner = "nw" | "ne" | "sw" | "se";
export type CropRatioId = "free" | "16:9" | "4:3" | "1:1";

export const CROP_RATIOS: { id: CropRatioId; label: string; ratio: number | null }[] = [
  { id: "free", label: "自由", ratio: null },
  { id: "16:9", label: "16:9", ratio: 16 / 9 },
  { id: "4:3", label: "4:3", ratio: 4 / 3 },
  { id: "1:1", label: "1:1", ratio: 1 },
];

export const MIN_CROP_SIZE = 24;
export const MIN_STAMP_SIZE = 18;

export interface BeautifyConfig {
  preset: PresetId;
  /** 外距留白(基準邏輯像素,會依圖片解析度比例縮放) */
  padding: number;
  /** 圖片圓角(基準邏輯像素) */
  radius: number;
  /** 柔和陰影強度(0~40) */
  shadow: number;
  /** 是否在截圖邊緣加 1px 細框,防止白底截圖融進白底簡報 */
  border: boolean;
  bg: BgStyle;
}

export type Annotation =
  | { kind: "rect"; x: number; y: number; w: number; h: number; color: string; size: StrokeSize }
  | { kind: "arrow"; x1: number; y1: number; x2: number; y2: number; color: string; size: StrokeSize }
  | { kind: "mosaic"; x: number; y: number; w: number; h: number; size: StrokeSize }
  | { kind: "highlight"; x: number; y: number; w: number; h: number; color: string }
  | { kind: "spotlight"; x: number; y: number; w: number; h: number }
  | { kind: "step"; x: number; y: number; num: number; color: string; size: StrokeSize }
  | { kind: "text"; x: number; y: number; text: string; color: string; size: StrokeSize; bg?: boolean }
  | { kind: "stamp"; icon: StampIconId; x: number; y: number; size: number; color: string; badge?: boolean };

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface HandlePoint {
  id: HandleId;
  x: number;
  y: number;
}

export interface FrameLayout {
  outW: number;
  outH: number;
  imgX: number;
  imgY: number;
  padPx: number;
  radiusPx: number;
  shadowPx: number;
  scale: number;
}

export const EDITOR_COLORS: { hex: string; label: string }[] = [
  { hex: "#EF4444", label: "簡報紅" },
  { hex: "#F97316", label: "強調橘" },
  { hex: "#FACC15", label: "螢光黃" },
  { hex: "#22C55E", label: "通過綠" },
  { hex: "#3B82F6", label: "簡報藍" },
  { hex: "#18181B", label: "炭黑" },
  { hex: "#FFFFFF", label: "純白" },
];

export const BEAUTIFY_PRESETS: { id: Exclude<PresetId, "custom">; label: string; desc: string; config: BeautifyConfig }[] = [
  {
    id: "none",
    label: "原圖",
    desc: "不加外框、維持原尺寸",
    config: { preset: "none", padding: 0, radius: 0, shadow: 0, border: false, bg: "transparent" },
  },
  {
    id: "float-alpha",
    label: "透明浮卡",
    desc: "透明背景＋圓角投影，貼任何底色簡報都自然",
    config: { preset: "float-alpha", padding: 32, radius: 14, shadow: 20, border: true, bg: "transparent" },
  },
  {
    id: "white-card",
    label: "簡報白卡",
    desc: "白底留白＋圓角投影＋細框",
    config: { preset: "white-card", padding: 28, radius: 14, shadow: 18, border: true, bg: "white" },
  },
  {
    id: "biz-blue",
    label: "商務藍底",
    desc: "淡藍灰漸層底色，適合重點大圖",
    config: { preset: "biz-blue", padding: 40, radius: 16, shadow: 24, border: true, bg: "slate-blue" },
  },
  {
    id: "dark-card",
    label: "深色展示",
    desc: "深灰漸層底色，適合深色簡報",
    config: { preset: "dark-card", padding: 36, radius: 16, shadow: 24, border: true, bg: "midnight" },
  },
];

export const BG_STYLES: { id: BgStyle; label: string; swatch: string }[] = [
  { id: "transparent", label: "透明", swatch: "checker" },
  { id: "white", label: "純白", swatch: "#ffffff" },
  { id: "soft-gray", label: "淡灰", swatch: "#eef1f6" },
  { id: "slate-blue", label: "商務藍", swatch: "linear-gradient(135deg, #dce8f9 0%, #eef2ff 50%, #dbeafe 100%)" },
  { id: "warm-sunset", label: "暖橘米", swatch: "linear-gradient(135deg, #fef3c7 0%, #fde68a 50%, #fed7aa 100%)" },
  { id: "midnight", label: "深灰藍", swatch: "linear-gradient(135deg, #1e293b 0%, #0f172a 100%)" },
];

export const DEFAULT_BEAUTIFY: BeautifyConfig = { ...BEAUTIFY_PRESETS[0].config };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** 依圖片尺寸計算視覺縮放係數(720px 為基準 1.0,限制在 0.75~2.4 之間) */
export function scaleFactor(imgW: number, imgH: number): number {
  const ref = Math.min(Math.max(imgW, 1), Math.max(imgH, 1));
  return clamp(ref / 720, 0.75, 2.4);
}

/** 計算套用簡報外框後的輸出尺寸與原圖放置座標 */
export function computeFrameLayout(imgW: number, imgH: number, cfg: BeautifyConfig): FrameLayout {
  const w = Math.max(1, Math.round(imgW));
  const h = Math.max(1, Math.round(imgH));
  const scale = scaleFactor(w, h);
  const padPx = cfg.padding > 0 ? Math.round(clamp(cfg.padding, 0, 80) * scale) : 0;
  const maxR = Math.floor(Math.min(w, h) / 2);
  const radiusPx = cfg.radius > 0 ? Math.min(Math.round(clamp(cfg.radius, 0, 48) * scale), maxR) : 0;
  const shadowPx = cfg.shadow > 0 ? Math.round(clamp(cfg.shadow, 0, 48) * scale) : 0;
  return {
    outW: w + padPx * 2,
    outH: h + padPx * 2,
    imgX: padPx,
    imgY: padPx,
    padPx,
    radiusPx,
    shadowPx,
    scale,
  };
}

/** 按住 Shift 畫箭頭時吸附至最近的 45° 方向 */
export function snapLinePoint(x1: number, y1: number, x2: number, y2: number, shift: boolean): { x: number; y: number } {
  if (!shift) return { x: x2, y: y2 };
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len === 0) return { x: x2, y: y2 };
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  return { x: x1 + Math.cos(angle) * len, y: y1 + Math.sin(angle) * len };
}

/** 按住 Shift 畫矩形時鎖定為正方形 */
export function snapRectEnd(x1: number, y1: number, x2: number, y2: number, shift: boolean): { x: number; y: number } {
  if (!shift) return { x: x2, y: y2 };
  const dx = x2 - x1;
  const dy = y2 - y1;
  const side = Math.max(Math.abs(dx), Math.abs(dy));
  return { x: x1 + (dx < 0 ? -side : side), y: y1 + (dy < 0 ? -side : side) };
}

/** 將任意拖曳起訖點正規化並裁切到圖片範圍內 */
export function normalizeBox(x1: number, y1: number, x2: number, y2: number, imgW: number, imgH: number): Box {
  const ax = clamp(Math.min(x1, x2), 0, imgW);
  const ay = clamp(Math.min(y1, y2), 0, imgH);
  const bx = clamp(Math.max(x1, x2), 0, imgW);
  const by = clamp(Math.max(y1, y2), 0, imgH);
  return { x: ax, y: ay, w: bx - ax, h: by - ay };
}

/** 過濾誤觸產生的極小標註 */
export function isMeaningfulAnnotation(a: Annotation, scale: number): boolean {
  const minDrag = 6 * scale;
  switch (a.kind) {
    case "rect":
    case "mosaic":
    case "highlight":
    case "spotlight":
      return Math.max(a.w, a.h) >= minDrag && a.w >= 2 && a.h >= 2;
    case "arrow":
      return Math.hypot(a.x2 - a.x1, a.y2 - a.y1) >= 8 * scale;
    case "text":
      return a.text.trim().length > 0;
    case "step":
      return true;
    case "stamp":
      return a.size >= 12;
  }
}

/** 計算下一個步驟編號(自動跟隨目前最大編號 + 1;復原或清空會自動回退) */
export function nextStepNumber(annotations: readonly Annotation[]): number {
  let max = 0;
  for (const a of annotations) {
    if (a.kind === "step" && a.num > max) max = a.num;
  }
  return max + 1;
}

/** 驗證並將裁切框限制在原圖像素範圍內 */
export function clampCropBox(crop: Box | null, imgW: number, imgH: number): Box {
  if (!crop) return { x: 0, y: 0, w: imgW, h: imgH };
  const minW = Math.min(MIN_CROP_SIZE, imgW);
  const minH = Math.min(MIN_CROP_SIZE, imgH);
  const w = clamp(Math.round(crop.w), minW, imgW);
  const h = clamp(Math.round(crop.h), minH, imgH);
  const x = clamp(Math.round(crop.x), 0, Math.max(0, imgW - w));
  const y = clamp(Math.round(crop.y), 0, Math.max(0, imgH - h));
  return { x, y, w, h };
}

/** 檢查裁切框是否等同整張原圖(不需套用裁切) */
export function isFullCrop(crop: Box | null, imgW: number, imgH: number): boolean {
  if (!crop) return true;
  return crop.x <= 1 && crop.y <= 1 && crop.w >= imgW - 2 && crop.h >= imgH - 2;
}

/** 依指定長寬比在目前框(或整張原圖)內置中裁出最大裁切框 */
export function fitCropToRatio(imgW: number, imgH: number, ratio: number, within?: Box | null): Box {
  const base = within ? clampCropBox(within, imgW, imgH) : { x: 0, y: 0, w: imgW, h: imgH };
  let w = base.w;
  let h = w / ratio;
  if (h > base.h) {
    h = base.h;
    w = h * ratio;
  }
  const rw = Math.max(Math.min(MIN_CROP_SIZE, imgW), Math.round(w));
  const rh = Math.max(Math.min(MIN_CROP_SIZE, imgH), Math.round(h));
  const cx = base.x + base.w / 2;
  const cy = base.y + base.h / 2;
  return clampCropBox({ x: Math.round(cx - rw / 2), y: Math.round(cy - rh / 2), w: rw, h: rh }, imgW, imgH);
}

/** 從錨點拖曳裁切框(若鎖定比例則自動計算並限制在原圖範圍內) */
export function normalizeCropDrag(
  anchorX: number,
  anchorY: number,
  curX: number,
  curY: number,
  imgW: number,
  imgH: number,
  ratio: number | null,
): Box {
  const ax = clamp(anchorX, 0, imgW);
  const ay = clamp(anchorY, 0, imgH);
  const cx = clamp(curX, 0, imgW);
  const cy = clamp(curY, 0, imgH);
  if (!ratio) {
    return normalizeBox(ax, ay, cx, cy, imgW, imgH);
  }
  const dirX = cx < ax ? -1 : 1;
  const dirY = cy < ay ? -1 : 1;
  const maxW = dirX > 0 ? imgW - ax : ax;
  const maxH = dirY > 0 ? imgH - ay : ay;
  let w = Math.abs(cx - ax);
  let h = Math.abs(cy - ay);
  if (w / Math.max(h, 1e-6) > ratio) {
    h = w / ratio;
  } else {
    w = h * ratio;
  }
  if (w > maxW) {
    w = maxW;
    h = w / ratio;
  }
  if (h > maxH) {
    h = maxH;
    w = h * ratio;
  }
  const x = dirX > 0 ? ax : ax - w;
  const y = dirY > 0 ? ay : ay - h;
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}

/** 拖曳裁切框四角調整大小 */
export function resizeCropBox(
  box: Box,
  corner: CropCorner,
  px: number,
  py: number,
  imgW: number,
  imgH: number,
  ratio: number | null,
): Box {
  const anchor =
    corner === "nw" ? { x: box.x + box.w, y: box.y + box.h }
    : corner === "ne" ? { x: box.x, y: box.y + box.h }
    : corner === "sw" ? { x: box.x + box.w, y: box.y }
    : { x: box.x, y: box.y };
  const next = normalizeCropDrag(anchor.x, anchor.y, px, py, imgW, imgH, ratio);
  const minW = Math.min(MIN_CROP_SIZE, imgW);
  const minH = Math.min(MIN_CROP_SIZE, imgH);
  if (next.w < minW || next.h < minH) return box;
  return next;
}

/** 移動裁切框位置並維持在原圖範圍內 */
export function translateCropBox(box: Box, dx: number, dy: number, imgW: number, imgH: number): Box {
  return {
    x: clamp(Math.round(box.x + dx), 0, Math.max(0, imgW - box.w)),
    y: clamp(Math.round(box.y + dy), 0, Math.max(0, imgH - box.h)),
    w: box.w,
    h: box.h,
  };
}

/** 檢查滑鼠是否命中裁切框四個角控制點 */
export function hitTestCropCorner(box: Box, px: number, py: number, scale: number): CropCorner | null {
  const tol = Math.max(14, 15 * scale);
  const corners: { id: CropCorner; x: number; y: number }[] = [
    { id: "nw", x: box.x, y: box.y },
    { id: "ne", x: box.x + box.w, y: box.y },
    { id: "sw", x: box.x, y: box.y + box.h },
    { id: "se", x: box.x + box.w, y: box.y + box.h },
  ];
  let best: CropCorner | null = null;
  let bestDist = tol;
  for (const c of corners) {
    const d = Math.hypot(px - c.x, py - c.y);
    if (d <= bestDist) {
      bestDist = d;
      best = c.id;
    }
  }
  return best;
}

function strokePx(size: StrokeSize, scale: number): number {
  const base = size === "sm" ? 3 : size === "md" ? 5 : 8;
  return Math.max(2, base * scale);
}

function mosaicBlockPx(size: StrokeSize, scale: number): number {
  const base = size === "sm" ? 9 : size === "md" ? 15 : 22;
  return Math.max(4, Math.round(base * scale));
}

function stepRadiusPx(size: StrokeSize, scale: number): number {
  return (size === "sm" ? 13 : size === "md" ? 17 : 22) * scale;
}

function textFontPx(size: StrokeSize, scale: number): number {
  return Math.round((size === "sm" ? 18 : size === "md" ? 24 : 32) * scale);
}

/** 依粗細字級與圖片縮放係數計算圖示初始邊長(像素) */
export function stampSizePx(size: StrokeSize, scale: number): number {
  const base = size === "sm" ? 32 : size === "md" ? 46 : 64;
  return Math.max(MIN_STAMP_SIZE, Math.round(base * scale));
}

/** 圖示標註是否使用實心圓底徽章樣式(預設 false 為純向量圖示) */
export function hasStampBadge(a: Extract<Annotation, { kind: "stamp" }>): boolean {
  return a.badge === true;
}

function estimateLineWidth(line: string, fontPx: number): number {
  let w = 0;
  for (const ch of line) {
    w += ch.charCodeAt(0) > 0xff ? fontPx : fontPx * 0.6;
  }
  return w;
}

/** 文字標註是否顯示實心膠囊底色(省略時預設為 true,向下相容既有資料) */
export function hasTextBg(a: Extract<Annotation, { kind: "text" }>): boolean {
  return a.bg !== false;
}

/** 依 WCAG 2.1 相對亮度判斷是否為淺色(支援從常用色票庫套用的任意品牌色) */
function isLightFill(hex: string): boolean {
  const rgb = parseHex(hex);
  if (!rgb) return false;
  return relativeLuminance(rgb) > 0.45;
}

function measureTextBox(
  a: Extract<Annotation, { kind: "text" }>,
  scale: number,
  ctx?: CanvasRenderingContext2D | null,
): { boxW: number; boxH: number; fontPx: number; padX: number; padY: number; lineH: number; lines: string[] } {
  const fontPx = textFontPx(a.size, scale);
  const withBg = hasTextBg(a);
  const padX = Math.round(fontPx * (withBg ? 0.48 : 0.16));
  const padY = Math.round(fontPx * (withBg ? 0.28 : 0.1));
  const lineH = Math.round(fontPx * 1.32);
  const lines = (a.text.trim() || " ").split("\n");
  let maxW = 0;
  if (ctx) {
    ctx.save();
    ctx.font = `700 ${fontPx}px "Segoe UI", "Microsoft JhengHei UI", sans-serif`;
    for (const line of lines) maxW = Math.max(maxW, ctx.measureText(line).width);
    ctx.restore();
  } else {
    for (const line of lines) maxW = Math.max(maxW, estimateLineWidth(line, fontPx));
  }
  return {
    boxW: Math.max(24, Math.ceil(maxW) + padX * 2),
    boxH: lines.length * lineH + padY * 2,
    fontPx,
    padX,
    padY,
    lineH,
    lines,
  };
}

/** 計算標註在原圖像素空間的包圍框(供選取框、點擊判定與移動限制使用) */
export function annotationBounds(a: Annotation, scale: number, ctx?: CanvasRenderingContext2D | null): Box {
  switch (a.kind) {
    case "rect":
    case "mosaic":
    case "highlight":
    case "spotlight":
      return { x: a.x, y: a.y, w: a.w, h: a.h };
    case "arrow": {
      const x = Math.min(a.x1, a.x2);
      const y = Math.min(a.y1, a.y2);
      return { x, y, w: Math.abs(a.x2 - a.x1), h: Math.abs(a.y2 - a.y1) };
    }
    case "step": {
      const r = stepRadiusPx(a.size, scale);
      return { x: a.x - r, y: a.y - r, w: r * 2, h: r * 2 };
    }
    case "text": {
      const m = measureTextBox(a, scale, ctx);
      return { x: a.x, y: a.y, w: m.boxW, h: m.boxH };
    }
    case "stamp": {
      const half = a.size / 2;
      return { x: a.x - half, y: a.y - half, w: a.size, h: a.size };
    }
  }
}

/** 取得選中標註可拖曳調整的控制點(方框/馬賽克/螢光/聚光燈/圖示為四角、箭頭為頭尾兩端) */
export function annotationHandles(a: Annotation): HandlePoint[] {
  switch (a.kind) {
    case "rect":
    case "mosaic":
    case "highlight":
    case "spotlight":
      return [
        { id: "nw", x: a.x, y: a.y },
        { id: "ne", x: a.x + a.w, y: a.y },
        { id: "sw", x: a.x, y: a.y + a.h },
        { id: "se", x: a.x + a.w, y: a.y + a.h },
      ];
    case "stamp": {
      const half = a.size / 2;
      return [
        { id: "nw", x: a.x - half, y: a.y - half },
        { id: "ne", x: a.x + half, y: a.y - half },
        { id: "sw", x: a.x - half, y: a.y + half },
        { id: "se", x: a.x + half, y: a.y + half },
      ];
    }
    case "arrow":
      return [
        { id: "start", x: a.x1, y: a.y1 },
        { id: "end", x: a.x2, y: a.y2 },
      ];
    case "step":
    case "text":
      return [];
  }
}

/** 檢查滑鼠是否點在已選中標註的控制點上 */
export function hitTestHandle(a: Annotation, px: number, py: number, scale: number): HandleId | null {
  const tol = Math.max(10, 11 * scale);
  let best: HandleId | null = null;
  let bestDist = tol;
  for (const h of annotationHandles(a)) {
    const d = Math.hypot(px - h.x, py - h.y);
    if (d <= bestDist) {
      bestDist = d;
      best = h.id;
    }
  }
  return best;
}

function pointToSegmentDist(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function hitsBorder(px: number, py: number, b: Box, tol: number): boolean {
  const inOuter = px >= b.x - tol && px <= b.x + b.w + tol && py >= b.y - tol && py <= b.y + b.h + tol;
  if (!inOuter) return false;
  const inInner = px > b.x + tol && px < b.x + b.w - tol && py > b.y + tol && py < b.y + b.h - tol;
  return !inInner;
}

/**
 * 命中測試:回傳滑鼠點中的標註索引(由上層往下層找)。
 * 第一輪優先比對實心物件與空心方框/聚光燈邊緣(避免大框遮住框內的編號、圖示或文字),
 * 若第一輪皆未命中,第二輪才允許點空心方框或聚光燈內部方便直接拖移。
 */
export function hitTestAnnotation(
  annotations: readonly Annotation[],
  px: number,
  py: number,
  scale: number,
  ctx?: CanvasRenderingContext2D | null,
): number | null {
  for (let i = annotations.length - 1; i >= 0; i--) {
    const a = annotations[i];
    switch (a.kind) {
      case "step":
        if (Math.hypot(px - a.x, py - a.y) <= stepRadiusPx(a.size, scale) + 6 * scale) return i;
        break;
      case "stamp": {
        const half = a.size / 2 + 5 * scale;
        if (px >= a.x - half && px <= a.x + half && py >= a.y - half && py <= a.y + half) return i;
        break;
      }
      case "text": {
        const b = annotationBounds(a, scale, ctx);
        const pad = 4 * scale;
        if (px >= b.x - pad && px <= b.x + b.w + pad && py >= b.y - pad && py <= b.y + b.h + pad) return i;
        break;
      }
      case "arrow": {
        const tol = Math.max(10 * scale, strokePx(a.size, scale) * 1.9);
        if (pointToSegmentDist(px, py, a.x1, a.y1, a.x2, a.y2) <= tol) return i;
        break;
      }
      case "mosaic":
      case "highlight": {
        const pad = 4 * scale;
        if (px >= a.x - pad && px <= a.x + a.w + pad && py >= a.y - pad && py <= a.y + a.h + pad) return i;
        break;
      }
      case "rect": {
        const tol = Math.max(10 * scale, strokePx(a.size, scale) * 1.6);
        if (hitsBorder(px, py, a, tol)) return i;
        break;
      }
      case "spotlight": {
        const tol = Math.max(10 * scale, 10);
        if (hitsBorder(px, py, a, tol)) return i;
        break;
      }
    }
  }
  // 第二輪:若沒點到任何其他標註,點在紅框或聚光燈內部也視為選中
  for (let i = annotations.length - 1; i >= 0; i--) {
    const a = annotations[i];
    if ((a.kind === "rect" || a.kind === "spotlight") && px >= a.x && px <= a.x + a.w && py >= a.y && py <= a.y + a.h) {
      return i;
    }
  }
  return null;
}

/** 移動標註位置並限制在原圖範圍內(維持原本尺寸與箭頭方向) */
export function translateAnnotation(
  a: Annotation,
  dx: number,
  dy: number,
  imgW: number,
  imgH: number,
  scale: number,
  ctx?: CanvasRenderingContext2D | null,
): Annotation {
  switch (a.kind) {
    case "rect":
    case "mosaic":
    case "highlight":
    case "spotlight": {
      const nx = clamp(a.x + dx, 0, Math.max(0, imgW - a.w));
      const ny = clamp(a.y + dy, 0, Math.max(0, imgH - a.h));
      return { ...a, x: nx, y: ny };
    }
    case "arrow": {
      const minX = Math.min(a.x1, a.x2);
      const maxX = Math.max(a.x1, a.x2);
      const minY = Math.min(a.y1, a.y2);
      const maxY = Math.max(a.y1, a.y2);
      const cdx = clamp(dx, -minX, imgW - maxX);
      const cdy = clamp(dy, -minY, imgH - maxY);
      return { ...a, x1: a.x1 + cdx, y1: a.y1 + cdy, x2: a.x2 + cdx, y2: a.y2 + cdy };
    }
    case "step": {
      const r = stepRadiusPx(a.size, scale);
      return {
        ...a,
        x: clamp(a.x + dx, Math.min(r, imgW / 2), Math.max(imgW - r, imgW / 2)),
        y: clamp(a.y + dy, Math.min(r, imgH / 2), Math.max(imgH - r, imgH / 2)),
      };
    }
    case "stamp": {
      const half = a.size / 2;
      return {
        ...a,
        x: clamp(a.x + dx, Math.min(half, imgW / 2), Math.max(imgW - half, imgW / 2)),
        y: clamp(a.y + dy, Math.min(half, imgH / 2), Math.max(imgH - half, imgH / 2)),
      };
    }
    case "text": {
      const b = annotationBounds(a, scale, ctx);
      return {
        ...a,
        x: clamp(a.x + dx, 0, Math.max(0, imgW - Math.min(b.w, imgW))),
        y: clamp(a.y + dy, 0, Math.max(0, imgH - Math.min(b.h, imgH))),
      };
    }
  }
}

/** 拖曳控制點調整方框/圖示大小或箭頭起訖點 */
export function resizeAnnotation(
  a: Annotation,
  handle: HandleId,
  px: number,
  py: number,
  imgW: number,
  imgH: number,
  shift: boolean,
): Annotation {
  const cx = clamp(px, 0, imgW);
  const cy = clamp(py, 0, imgH);
  if (a.kind === "arrow") {
    if (handle === "start") {
      const end = snapLinePoint(a.x2, a.y2, cx, cy, shift);
      return { ...a, x1: clamp(end.x, 0, imgW), y1: clamp(end.y, 0, imgH) };
    }
    if (handle === "end") {
      const end = snapLinePoint(a.x1, a.y1, cx, cy, shift);
      return { ...a, x2: clamp(end.x, 0, imgW), y2: clamp(end.y, 0, imgH) };
    }
    return a;
  }
  if (a.kind === "stamp") {
    const half = a.size / 2;
    const anchor =
      handle === "nw" ? { x: a.x + half, y: a.y + half }
      : handle === "ne" ? { x: a.x - half, y: a.y + half }
      : handle === "sw" ? { x: a.x + half, y: a.y - half }
      : { x: a.x - half, y: a.y - half };
    const next = normalizeCropDrag(anchor.x, anchor.y, cx, cy, imgW, imgH, 1);
    const maxSide = Math.max(MIN_STAMP_SIZE, Math.min(imgW, imgH));
    const side = clamp(Math.min(next.w, next.h), MIN_STAMP_SIZE, maxSide);
    if (next.w < MIN_STAMP_SIZE || next.h < MIN_STAMP_SIZE) return a;
    const nh = side / 2;
    return {
      ...a,
      size: side,
      x: clamp(next.x + nh, Math.min(nh, imgW / 2), Math.max(imgW - nh, imgW / 2)),
      y: clamp(next.y + nh, Math.min(nh, imgH / 2), Math.max(imgH - nh, imgH / 2)),
    };
  }
  if (a.kind === "rect" || a.kind === "mosaic" || a.kind === "highlight" || a.kind === "spotlight") {
    const left = a.x;
    const top = a.y;
    const right = a.x + a.w;
    const bottom = a.y + a.h;
    const anchor =
      handle === "nw" ? { x: right, y: bottom }
      : handle === "ne" ? { x: left, y: bottom }
      : handle === "sw" ? { x: right, y: top }
      : { x: left, y: top };
    const target = a.kind === "rect" || a.kind === "spotlight" ? snapRectEnd(anchor.x, anchor.y, cx, cy, shift) : { x: cx, y: cy };
    const box = normalizeBox(anchor.x, anchor.y, target.x, target.y, imgW, imgH);
    const minSide = 8;
    const w = Math.max(minSide, box.w);
    const h = Math.max(minSide, box.h);
    const x = Math.min(box.x, Math.max(0, imgW - w));
    const y = Math.min(box.y, Math.max(0, imgH - h));
    return { ...a, x, y, w, h };
  }
  return a;
}

/** 純 RGBA 陣列區塊平均馬賽克(直接修改傳入的 ImageData 緩衝區,不可逆像素遮罩) */
export function pixelateRegion(
  data: Uint8ClampedArray,
  bufW: number,
  bufH: number,
  blockSize: number,
): void {
  const step = Math.max(2, Math.round(blockSize));
  for (let by = 0; by < bufH; by += step) {
    const yEnd = Math.min(by + step, bufH);
    for (let bx = 0; bx < bufW; bx += step) {
      const xEnd = Math.min(bx + step, bufW);
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let count = 0;
      for (let y = by; y < yEnd; y++) {
        let idx = (y * bufW + bx) * 4;
        for (let x = bx; x < xEnd; x++) {
          r += data[idx];
          g += data[idx + 1];
          b += data[idx + 2];
          a += data[idx + 3];
          count++;
          idx += 4;
        }
      }
      if (count === 0) continue;
      const mr = Math.round(r / count);
      const mg = Math.round(g / count);
      const mb = Math.round(b / count);
      const ma = Math.round(a / count);
      for (let y = by; y < yEnd; y++) {
        let idx = (y * bufW + bx) * 4;
        for (let x = bx; x < xEnd; x++) {
          data[idx] = mr;
          data[idx + 1] = mg;
          data[idx + 2] = mb;
          data[idx + 3] = ma;
          idx += 4;
        }
      }
    }
  }
}

function traceRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function fillBackground(ctx: CanvasRenderingContext2D, w: number, h: number, bg: BgStyle) {
  if (bg === "transparent") return;
  if (bg === "white") {
    ctx.fillStyle = "#ffffff";
  } else if (bg === "soft-gray") {
    ctx.fillStyle = "#eef1f6";
  } else {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    if (bg === "slate-blue") {
      grad.addColorStop(0, "#dce8f9");
      grad.addColorStop(0.5, "#eef2ff");
      grad.addColorStop(1, "#dbeafe");
    } else if (bg === "warm-sunset") {
      grad.addColorStop(0, "#fef3c7");
      grad.addColorStop(0.5, "#fde68a");
      grad.addColorStop(1, "#fed7aa");
    } else {
      grad.addColorStop(0, "#1e293b");
      grad.addColorStop(1, "#0f172a");
    }
    ctx.fillStyle = grad;
  }
  ctx.fillRect(0, 0, w, h);
}

function drawArrow(ctx: CanvasRenderingContext2D, a: Extract<Annotation, { kind: "arrow" }>, scale: number) {
  const sw = strokePx(a.size, scale);
  const dx = a.x2 - a.x1;
  const dy = a.y2 - a.y1;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;
  const angle = Math.atan2(dy, dx);
  const headLen = Math.min(len * 0.55, sw * 3.6);
  const headHalf = sw * 1.95;
  const shaftEndX = a.x2 - Math.cos(angle) * (headLen * 0.72);
  const shaftEndY = a.y2 - Math.sin(angle) * (headLen * 0.72);

  ctx.save();
  ctx.strokeStyle = a.color;
  ctx.fillStyle = a.color;
  ctx.lineWidth = sw;
  ctx.lineCap = "round";
  ctx.shadowColor = "rgba(0, 0, 0, 0.22)";
  ctx.shadowBlur = 4 * scale;
  ctx.shadowOffsetY = 1.5 * scale;

  ctx.beginPath();
  ctx.moveTo(a.x1, a.y1);
  ctx.lineTo(shaftEndX, shaftEndY);
  ctx.stroke();

  const perpX = -Math.sin(angle);
  const perpY = Math.cos(angle);
  const baseX = a.x2 - Math.cos(angle) * headLen;
  const baseY = a.y2 - Math.sin(angle) * headLen;
  ctx.beginPath();
  ctx.moveTo(a.x2, a.y2);
  ctx.lineTo(baseX + perpX * headHalf, baseY + perpY * headHalf);
  ctx.lineTo(baseX - perpX * headHalf, baseY - perpY * headHalf);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawStepBadge(ctx: CanvasRenderingContext2D, a: Extract<Annotation, { kind: "step" }>, scale: number) {
  const r = stepRadiusPx(a.size, scale);
  const label = String(a.num);
  const fontPx = Math.round(r * (label.length >= 2 ? 0.98 : 1.15));

  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.30)";
  ctx.shadowBlur = 6 * scale;
  ctx.shadowOffsetY = 2 * scale;
  ctx.beginPath();
  ctx.arc(a.x, a.y, r, 0, Math.PI * 2);
  ctx.fillStyle = a.color;
  ctx.fill();

  ctx.shadowColor = "transparent";
  ctx.lineWidth = Math.max(1.5, 2.2 * scale);
  ctx.strokeStyle = a.color.toUpperCase() === "#FFFFFF" ? "rgba(24, 24, 27, 0.38)" : "#ffffff";
  ctx.stroke();

  ctx.fillStyle = isLightFill(a.color) ? "#18181B" : "#ffffff";
  ctx.font = `700 ${fontPx}px "Segoe UI", "Microsoft JhengHei UI", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, a.x, a.y + fontPx * 0.04);
  ctx.restore();
}

function drawTextTag(ctx: CanvasRenderingContext2D, a: Extract<Annotation, { kind: "text" }>, scale: number) {
  const text = a.text.trim();
  if (!text) return;
  const { boxW, boxH, fontPx, padX, padY, lineH, lines } = measureTextBox(a, scale, ctx);
  const withBg = hasTextBg(a);

  ctx.save();
  ctx.font = `700 ${fontPx}px "Segoe UI", "Microsoft JhengHei UI", sans-serif`;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";

  if (withBg) {
    ctx.shadowColor = "rgba(0, 0, 0, 0.26)";
    ctx.shadowBlur = 8 * scale;
    ctx.shadowOffsetY = 2 * scale;
    traceRoundedRect(ctx, a.x, a.y, boxW, boxH, Math.round(fontPx * 0.32));
    ctx.fillStyle = a.color;
    ctx.fill();

    ctx.shadowColor = "transparent";
    ctx.fillStyle = isLightFill(a.color) ? "#18181B" : "#ffffff";
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], a.x + padX, a.y + padY + i * lineH + fontPx * 0.12);
    }
  } else {
    // 無底色純文字:所選顏色當字色,先畫淡淡對比外邊確保在深淺截圖上都清楚不糊
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(2, Math.round(fontPx * 0.14));
    ctx.strokeStyle = isLightFill(a.color) ? "rgba(24, 24, 27, 0.78)" : "rgba(255, 255, 255, 0.92)";
    ctx.shadowColor = "rgba(0, 0, 0, 0.18)";
    ctx.shadowBlur = 3 * scale;
    ctx.shadowOffsetY = 1 * scale;
    for (let i = 0; i < lines.length; i++) {
      ctx.strokeText(lines[i], a.x + padX, a.y + padY + i * lineH + fontPx * 0.12);
    }
    ctx.shadowColor = "transparent";
    ctx.fillStyle = a.color;
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], a.x + padX, a.y + padY + i * lineH + fontPx * 0.12);
    }
  }
  ctx.restore();
}

const pathCache = new Map<string, Path2D>();
function getCachedPath(d: string): Path2D {
  let p = pathCache.get(d);
  if (!p) {
    p = new Path2D(d);
    pathCache.set(d, p);
  }
  return p;
}

function drawStamp(ctx: CanvasRenderingContext2D, a: Extract<Annotation, { kind: "stamp" }>, scale: number) {
  const def = getStampIcon(a.icon);
  const badge = hasStampBadge(a);

  ctx.save();
  if (badge) {
    const r = a.size / 2;
    ctx.shadowColor = "rgba(0, 0, 0, 0.28)";
    ctx.shadowBlur = 6 * scale;
    ctx.shadowOffsetY = 2 * scale;
    ctx.beginPath();
    ctx.arc(a.x, a.y, r, 0, Math.PI * 2);
    ctx.fillStyle = a.color;
    ctx.fill();

    ctx.shadowColor = "transparent";
    ctx.lineWidth = Math.max(1.5, 2.2 * scale);
    ctx.strokeStyle = a.color.toUpperCase() === "#FFFFFF" ? "rgba(24, 24, 27, 0.38)" : "#ffffff";
    ctx.stroke();

    const inner = a.size * 0.62;
    const s = inner / 24;
    const fg = isLightFill(a.color) ? "#18181B" : "#ffffff";
    ctx.translate(a.x - inner / 2, a.y - inner / 2);
    ctx.scale(s, s);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (def.fills) {
      ctx.fillStyle = fg;
      for (const d of def.fills) ctx.fill(getCachedPath(d));
    }
    if (def.strokes) {
      ctx.strokeStyle = fg;
      ctx.lineWidth = 2.3;
      for (const d of def.strokes) ctx.stroke(getCachedPath(d));
    }
    if (def.dots) {
      ctx.fillStyle = fg;
      for (const [cx, cy, dr] of def.dots) {
        ctx.beginPath();
        ctx.arc(cx, cy, dr, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    const s = a.size / 24;
    const halo = isLightFill(a.color) ? "rgba(24, 24, 27, 0.72)" : "rgba(255, 255, 255, 0.92)";
    ctx.translate(a.x - a.size / 2, a.y - a.size / 2);
    ctx.scale(s, s);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // 先畫柔和對比外框與微影,確保純向量圖示在淺色報表與深色截圖上都清楚銳利
    ctx.shadowColor = "rgba(0, 0, 0, 0.18)";
    ctx.shadowBlur = 2.6 * scale;
    ctx.shadowOffsetY = 1 * scale;
    if (def.fills) {
      ctx.strokeStyle = halo;
      ctx.lineWidth = 2.6;
      for (const d of def.fills) ctx.stroke(getCachedPath(d));
    }
    if (def.strokes) {
      ctx.strokeStyle = halo;
      ctx.lineWidth = 4.4;
      for (const d of def.strokes) ctx.stroke(getCachedPath(d));
    }
    if (def.dots) {
      ctx.fillStyle = halo;
      for (const [cx, cy, dr] of def.dots) {
        ctx.beginPath();
        ctx.arc(cx, cy, dr + 0.95, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.shadowColor = "transparent";
    if (def.fills) {
      ctx.fillStyle = a.color;
      for (const d of def.fills) ctx.fill(getCachedPath(d));
    }
    if (def.strokes) {
      ctx.strokeStyle = a.color;
      ctx.lineWidth = 2.4;
      for (const d of def.strokes) ctx.stroke(getCachedPath(d));
    }
    if (def.dots) {
      ctx.fillStyle = a.color;
      for (const [cx, cy, dr] of def.dots) {
        ctx.beginPath();
        ctx.arc(cx, cy, dr, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

function drawSelectionOverlay(
  ctx: CanvasRenderingContext2D,
  a: Annotation,
  layout: FrameLayout,
  measureCtx: CanvasRenderingContext2D,
  viewX = 0,
  viewY = 0,
) {
  const ox = layout.imgX - viewX;
  const oy = layout.imgY - viewY;
  const s = layout.scale;

  ctx.save();
  ctx.strokeStyle = "#38BDF8";
  ctx.lineWidth = Math.max(1.5, 1.8 * s);
  ctx.setLineDash([5 * s, 4 * s]);

  if (a.kind === "arrow") {
    ctx.beginPath();
    ctx.moveTo(ox + a.x1, oy + a.y1);
    ctx.lineTo(ox + a.x2, oy + a.y2);
    ctx.stroke();
  } else {
    const b = annotationBounds(a, s, measureCtx);
    const pad = a.kind === "step" || a.kind === "text" ? 4 * s : 0;
    ctx.strokeRect(ox + b.x - pad, oy + b.y - pad, b.w + pad * 2, b.h + pad * 2);
  }

  ctx.setLineDash([]);
  const hr = Math.max(5, 5.5 * s);
  for (const h of annotationHandles(a)) {
    ctx.beginPath();
    ctx.arc(ox + h.x, oy + h.y, hr, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.lineWidth = Math.max(1.8, 2 * s);
    ctx.strokeStyle = "#0284C7";
    ctx.stroke();
  }
  ctx.restore();
}

function drawCropOverlay(
  ctx: CanvasRenderingContext2D,
  crop: Box,
  imgW: number,
  imgH: number,
  scale: number,
) {
  const x = Math.round(crop.x);
  const y = Math.round(crop.y);
  const w = Math.round(crop.w);
  const h = Math.round(crop.h);

  ctx.save();
  // 裁切框外壓暗
  ctx.fillStyle = "rgba(15, 23, 42, 0.56)";
  ctx.fillRect(0, 0, imgW, y);
  ctx.fillRect(0, y + h, imgW, Math.max(0, imgH - (y + h)));
  ctx.fillRect(0, y, x, h);
  ctx.fillRect(x + w, y, Math.max(0, imgW - (x + w)), h);

  // 三分線構圖輔助線
  ctx.strokeStyle = "rgba(255, 255, 255, 0.34)";
  ctx.lineWidth = Math.max(1, scale);
  ctx.beginPath();
  for (const frac of [1 / 3, 2 / 3]) {
    ctx.moveTo(x + w * frac, y);
    ctx.lineTo(x + w * frac, y + h);
    ctx.moveTo(x, y + h * frac);
    ctx.lineTo(x + w, y + h * frac);
  }
  ctx.stroke();

  // 裁切框白邊
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = Math.max(1.5, 2 * scale);
  ctx.strokeRect(x + 0.5, y + 0.5, Math.max(1, w - 1), Math.max(1, h - 1));

  // 四角 L 形白色拉柄(帶柔影讓白底圖也清楚可見)
  const arm = Math.min(Math.round(18 * scale), Math.floor(w / 3), Math.floor(h / 3));
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = Math.max(3, 3.8 * scale);
  ctx.lineCap = "square";
  ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
  ctx.shadowBlur = 4 * scale;
  ctx.beginPath();
  // nw
  ctx.moveTo(x, y + arm); ctx.lineTo(x, y); ctx.lineTo(x + arm, y);
  // ne
  ctx.moveTo(x + w - arm, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + arm);
  // sw
  ctx.moveTo(x, y + h - arm); ctx.lineTo(x, y + h); ctx.lineTo(x + arm, y + h);
  // se
  ctx.moveTo(x + w - arm, y + h); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w, y + h - arm);
  ctx.stroke();

  // 尺寸小標籤
  ctx.shadowColor = "transparent";
  const label = `${w} × ${h}`;
  const fontPx = Math.max(11, Math.round(12.5 * scale));
  ctx.font = `600 ${fontPx}px "Segoe UI", "Microsoft JhengHei UI", sans-serif`;
  const tw = Math.ceil(ctx.measureText(label).width);
  const padX = Math.round(7 * scale);
  const pillW = tw + padX * 2;
  const pillH = Math.round(fontPx * 1.65);
  const px = clamp(x + 8 * scale, 4, Math.max(4, imgW - pillW - 4));
  const py = y - pillH - 6 * scale >= 4 ? y - pillH - 6 * scale : y + 8 * scale;
  traceRoundedRect(ctx, px, py, pillW, pillH, Math.round(4 * scale));
  ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(label, px + padX, py + pillH / 2 + 0.5);
  ctx.restore();
}

let cachedMaskCanvas: HTMLCanvasElement | null = null;
function getMaskCanvas(w: number, h: number): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (!cachedMaskCanvas) cachedMaskCanvas = document.createElement("canvas");
  if (cachedMaskCanvas.width !== w || cachedMaskCanvas.height !== h) {
    cachedMaskCanvas.width = w;
    cachedMaskCanvas.height = h;
  }
  return cachedMaskCanvas;
}

/**
 * 將原圖、全部標註(含拖曳中的草稿)、聚光燈聚焦、非破壞性裁切與簡報外框合成到 `outCanvas`。
 * - `selectedIndex` 僅在編輯預覽時繪製選取框與控制點;匯出複製/存檔時務必傳 `null`。
 * - `cropOverlay` 非 null 時進入裁切互動預覽(顯示完整原圖並疊加裁切框與三分線)。
 */
export function renderComposition(
  outCanvas: HTMLCanvasElement,
  workCanvas: HTMLCanvasElement,
  img: CanvasImageSource,
  imgW: number,
  imgH: number,
  annotations: readonly Annotation[],
  draft: Annotation | null,
  cfg: BeautifyConfig,
  selectedIndex: number | null = null,
  crop: Box | null = null,
  cropOverlay: Box | null = null,
): FrameLayout {
  const editingCrop = cropOverlay !== null;
  const view = editingCrop ? { x: 0, y: 0, w: imgW, h: imgH } : clampCropBox(crop, imgW, imgH);
  const workW = Math.max(1, Math.round(view.w));
  const workH = Math.max(1, Math.round(view.h));
  const effectiveCfg = editingCrop ? DEFAULT_BEAUTIFY : cfg;

  const layout = computeFrameLayout(workW, workH, effectiveCfg);
  if (workCanvas.width !== workW || workCanvas.height !== workH) {
    workCanvas.width = workW;
    workCanvas.height = workH;
  }
  const wctx = workCanvas.getContext("2d", { willReadFrequently: true });
  const octx = outCanvas.getContext("2d");
  if (!wctx || !octx) return layout;

  // 第一層:裁切後的原圖 + 馬賽克 + 螢光 + 聚光燈 + 向量標註
  wctx.clearRect(0, 0, workW, workH);
  wctx.drawImage(img, view.x, view.y, view.w, view.h, 0, 0, workW, workH);

  const list: Annotation[] = draft ? [...annotations, draft] : [...annotations];

  // 先做所有馬賽克(只糊原圖,不糊上面蓋的紅框、箭頭或編號)
  for (const a of list) {
    if (a.kind !== "mosaic") continue;
    const rx = Math.max(0, Math.floor(a.x - view.x));
    const ry = Math.max(0, Math.floor(a.y - view.y));
    const rx2 = Math.min(workW, Math.ceil(a.x + a.w - view.x));
    const ry2 = Math.min(workH, Math.ceil(a.y + a.h - view.y));
    const rw = rx2 - rx;
    const rh = ry2 - ry;
    if (rw < 2 || rh < 2) continue;
    const imgData = wctx.getImageData(rx, ry, rw, rh);
    pixelateRegion(imgData.data, rw, rh, mosaicBlockPx(a.size, layout.scale));
    wctx.putImageData(imgData, rx, ry);
  }

  // 螢光標記置於線條標註下方
  wctx.save();
  wctx.translate(-view.x, -view.y);
  for (const a of list) {
    if (a.kind !== "highlight") continue;
    wctx.save();
    wctx.globalAlpha = 0.36;
    wctx.fillStyle = a.color;
    traceRoundedRect(wctx, a.x, a.y, a.w, a.h, Math.min(6 * layout.scale, a.w / 2, a.h / 2));
    wctx.fill();
    wctx.restore();
  }
  wctx.restore();

  // 聚光燈聚焦層:將框外壓暗,保留一或多個圓角聚焦窗口(多個窗口重疊也能正確挖空)
  const spotlights = list.filter((a): a is Extract<Annotation, { kind: "spotlight" }> => a.kind === "spotlight");
  if (spotlights.length > 0) {
    const mask = getMaskCanvas(workW, workH);
    const mctx = mask?.getContext("2d");
    if (mask && mctx) {
      mctx.clearRect(0, 0, workW, workH);
      mctx.fillStyle = "rgba(15, 23, 42, 0.56)";
      mctx.fillRect(0, 0, workW, workH);
      mctx.save();
      mctx.translate(-view.x, -view.y);
      mctx.globalCompositeOperation = "destination-out";
      mctx.fillStyle = "#000000";
      for (const sp of spotlights) {
        traceRoundedRect(mctx, sp.x, sp.y, sp.w, sp.h, Math.min(8 * layout.scale, sp.w / 2, sp.h / 2));
        mctx.fill();
      }
      mctx.restore();
      wctx.drawImage(mask, 0, 0);
    }
    // 聚焦窗外加淡淡亮邊提升簡報層次感
    wctx.save();
    wctx.translate(-view.x, -view.y);
    wctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
    wctx.lineWidth = Math.max(1.5, 2 * layout.scale);
    for (const sp of spotlights) {
      traceRoundedRect(wctx, sp.x, sp.y, sp.w, sp.h, Math.min(8 * layout.scale, sp.w / 2, sp.h / 2));
      wctx.stroke();
    }
    wctx.restore();
  }

  // 紅框、箭頭、文字標籤、步驟圓點(畫在聚光燈壓暗層上方,確保指標與說明永遠清晰亮眼)
  wctx.save();
  wctx.translate(-view.x, -view.y);
  for (const a of list) {
    if (a.kind === "rect") {
      wctx.save();
      wctx.strokeStyle = a.color;
      wctx.lineWidth = strokePx(a.size, layout.scale);
      wctx.shadowColor = "rgba(0, 0, 0, 0.22)";
      wctx.shadowBlur = 4 * layout.scale;
      wctx.shadowOffsetY = 1.5 * layout.scale;
      traceRoundedRect(wctx, a.x, a.y, a.w, a.h, 4 * layout.scale);
      wctx.stroke();
      wctx.restore();
    } else if (a.kind === "arrow") {
      drawArrow(wctx, a, layout.scale);
    } else if (a.kind === "text") {
      drawTextTag(wctx, a, layout.scale);
    } else if (a.kind === "step") {
      drawStepBadge(wctx, a, layout.scale);
    } else if (a.kind === "stamp") {
      drawStamp(wctx, a, layout.scale);
    }
  }
  wctx.restore();

  // 第二層:簡報背景 + 投影 + 圓角裁切圖片 + 細框
  if (outCanvas.width !== layout.outW || outCanvas.height !== layout.outH) {
    outCanvas.width = layout.outW;
    outCanvas.height = layout.outH;
  }
  octx.clearRect(0, 0, layout.outW, layout.outH);
  fillBackground(octx, layout.outW, layout.outH, effectiveCfg.bg);

  if (layout.shadowPx > 0) {
    octx.save();
    octx.shadowColor = effectiveCfg.bg === "midnight" ? "rgba(0, 0, 0, 0.55)" : "rgba(15, 23, 42, 0.28)";
    octx.shadowBlur = layout.shadowPx * 1.4;
    octx.shadowOffsetX = 0;
    octx.shadowOffsetY = Math.round(layout.shadowPx * 0.42);
    octx.fillStyle = effectiveCfg.bg === "midnight" ? "#0f172a" : "#ffffff";
    traceRoundedRect(octx, layout.imgX, layout.imgY, workW, workH, layout.radiusPx);
    octx.fill();
    octx.restore();
  }

  octx.save();
  if (layout.radiusPx > 0) {
    traceRoundedRect(octx, layout.imgX, layout.imgY, workW, workH, layout.radiusPx);
    octx.clip();
  }
  octx.drawImage(workCanvas, layout.imgX, layout.imgY);
  octx.restore();

  if (effectiveCfg.border) {
    octx.save();
    octx.strokeStyle = effectiveCfg.bg === "midnight" ? "rgba(255, 255, 255, 0.16)" : "rgba(15, 23, 42, 0.14)";
    octx.lineWidth = Math.max(1, Math.round(layout.scale));
    traceRoundedRect(
      octx,
      layout.imgX + 0.5,
      layout.imgY + 0.5,
      Math.max(1, workW - 1),
      Math.max(1, workH - 1),
      layout.radiusPx,
    );
    octx.stroke();
    octx.restore();
  }

  // 第三層(僅預覽用):裁切互動遮罩或選取框與控制點
  if (cropOverlay) {
    drawCropOverlay(octx, cropOverlay, imgW, imgH, layout.scale);
  } else if (selectedIndex !== null && selectedIndex >= 0 && selectedIndex < annotations.length) {
    drawSelectionOverlay(octx, annotations[selectedIndex], layout, wctx, view.x, view.y);
  }

  return layout;
}
