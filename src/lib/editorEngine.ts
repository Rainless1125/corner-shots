/**
 * 圖片標註與簡報美化的純邏輯與 Canvas 繪製引擎。
 * 所有座標皆儲存在「原圖像素空間」，確保切換外框、圓角、留白或背景時標註完全不會位移。
 */

export type ToolId = "rect" | "arrow" | "mosaic" | "step" | "highlight" | "text";
export type StrokeSize = "sm" | "md" | "lg";
export type BgStyle = "transparent" | "white" | "soft-gray" | "slate-blue" | "warm-sunset" | "midnight";
export type PresetId = "none" | "white-card" | "float-alpha" | "biz-blue" | "dark-card" | "custom";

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
  | { kind: "step"; x: number; y: number; num: number; color: string; size: StrokeSize }
  | { kind: "text"; x: number; y: number; text: string; color: string; size: StrokeSize };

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
export function normalizeBox(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  imgW: number,
  imgH: number,
): { x: number; y: number; w: number; h: number } {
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
      return Math.max(a.w, a.h) >= minDrag && a.w >= 2 && a.h >= 2;
    case "arrow":
      return Math.hypot(a.x2 - a.x1, a.y2 - a.y1) >= 8 * scale;
    case "text":
      return a.text.trim().length > 0;
    case "step":
      return true;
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

function strokePx(size: StrokeSize, scale: number): number {
  const base = size === "sm" ? 3 : size === "md" ? 5 : 8;
  return Math.max(2, base * scale);
}

function mosaicBlockPx(size: StrokeSize, scale: number): number {
  const base = size === "sm" ? 9 : size === "md" ? 15 : 22;
  return Math.max(4, Math.round(base * scale));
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
  const r = (a.size === "sm" ? 13 : a.size === "md" ? 17 : 22) * scale;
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
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();

  ctx.fillStyle = a.color === "#FACC15" ? "#18181B" : "#ffffff";
  ctx.font = `700 ${fontPx}px "Segoe UI", "Microsoft JhengHei UI", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, a.x, a.y + fontPx * 0.04);
  ctx.restore();
}

function drawTextTag(ctx: CanvasRenderingContext2D, a: Extract<Annotation, { kind: "text" }>, scale: number) {
  const text = a.text.trim();
  if (!text) return;
  const fontPx = Math.round((a.size === "sm" ? 18 : a.size === "md" ? 24 : 32) * scale);
  const padX = Math.round(fontPx * 0.48);
  const padY = Math.round(fontPx * 0.28);

  ctx.save();
  ctx.font = `700 ${fontPx}px "Segoe UI", "Microsoft JhengHei UI", sans-serif`;
  const lines = text.split("\n");
  const lineH = Math.round(fontPx * 1.32);
  const maxW = lines.reduce((m, line) => Math.max(m, ctx.measureText(line).width), 0);
  const boxW = Math.ceil(maxW) + padX * 2;
  const boxH = lines.length * lineH + padY * 2;

  ctx.shadowColor = "rgba(0, 0, 0, 0.26)";
  ctx.shadowBlur = 8 * scale;
  ctx.shadowOffsetY = 2 * scale;
  traceRoundedRect(ctx, a.x, a.y, boxW, boxH, Math.round(fontPx * 0.32));
  ctx.fillStyle = a.color;
  ctx.fill();

  ctx.shadowColor = "transparent";
  ctx.fillStyle = a.color === "#FACC15" ? "#18181B" : "#ffffff";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], a.x + padX, a.y + padY + i * lineH + fontPx * 0.12);
  }
  ctx.restore();
}

/**
 * 將原圖、全部標註(含拖曳中的草稿)與簡報外框合成到 `outCanvas`。
 * `workCanvas` 為可重複使用的原圖大小緩衝畫布,避免拖曳期間反覆配置大塊記憶體。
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
): FrameLayout {
  const layout = computeFrameLayout(imgW, imgH, cfg);
  if (workCanvas.width !== imgW || workCanvas.height !== imgH) {
    workCanvas.width = imgW;
    workCanvas.height = imgH;
  }
  const wctx = workCanvas.getContext("2d", { willReadFrequently: true });
  const octx = outCanvas.getContext("2d");
  if (!wctx || !octx) return layout;

  // 第一層:原圖 + 馬賽克 + 向量標註
  wctx.clearRect(0, 0, imgW, imgH);
  wctx.drawImage(img, 0, 0, imgW, imgH);

  const list: Annotation[] = draft ? [...annotations, draft] : [...annotations];

  // 先做所有馬賽克(只糊原圖,不糊上面蓋的紅框、箭頭或編號)
  for (const a of list) {
    if (a.kind !== "mosaic") continue;
    const rx = Math.max(0, Math.floor(a.x));
    const ry = Math.max(0, Math.floor(a.y));
    const rw = Math.min(imgW - rx, Math.ceil(a.w));
    const rh = Math.min(imgH - ry, Math.ceil(a.h));
    if (rw < 2 || rh < 2) continue;
    const imgData = wctx.getImageData(rx, ry, rw, rh);
    pixelateRegion(imgData.data, rw, rh, mosaicBlockPx(a.size, layout.scale));
    wctx.putImageData(imgData, rx, ry);
  }

  // 螢光標記置於線條標註下方
  for (const a of list) {
    if (a.kind !== "highlight") continue;
    wctx.save();
    wctx.globalAlpha = 0.36;
    wctx.fillStyle = a.color;
    traceRoundedRect(wctx, a.x, a.y, a.w, a.h, Math.min(6 * layout.scale, a.w / 2, a.h / 2));
    wctx.fill();
    wctx.restore();
  }

  // 紅框、箭頭、文字標籤、步驟圓點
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
    }
  }

  // 第二層:簡報背景 + 投影 + 圓角裁切圖片 + 細框
  if (outCanvas.width !== layout.outW || outCanvas.height !== layout.outH) {
    outCanvas.width = layout.outW;
    outCanvas.height = layout.outH;
  }
  octx.clearRect(0, 0, layout.outW, layout.outH);
  fillBackground(octx, layout.outW, layout.outH, cfg.bg);

  if (layout.shadowPx > 0) {
    octx.save();
    octx.shadowColor = cfg.bg === "midnight" ? "rgba(0, 0, 0, 0.55)" : "rgba(15, 23, 42, 0.28)";
    octx.shadowBlur = layout.shadowPx * 1.4;
    octx.shadowOffsetX = 0;
    octx.shadowOffsetY = Math.round(layout.shadowPx * 0.42);
    // 用不透明圓角底色投出完整投影,接著圖片會蓋掉這個區域
    octx.fillStyle = cfg.bg === "midnight" ? "#0f172a" : "#ffffff";
    traceRoundedRect(octx, layout.imgX, layout.imgY, imgW, imgH, layout.radiusPx);
    octx.fill();
    octx.restore();
  }

  octx.save();
  if (layout.radiusPx > 0) {
    traceRoundedRect(octx, layout.imgX, layout.imgY, imgW, imgH, layout.radiusPx);
    octx.clip();
  }
  octx.drawImage(workCanvas, layout.imgX, layout.imgY);
  octx.restore();

  if (cfg.border) {
    octx.save();
    octx.strokeStyle = cfg.bg === "midnight" ? "rgba(255, 255, 255, 0.16)" : "rgba(15, 23, 42, 0.14)";
    octx.lineWidth = Math.max(1, Math.round(layout.scale));
    traceRoundedRect(
      octx,
      layout.imgX + 0.5,
      layout.imgY + 0.5,
      Math.max(1, imgW - 1),
      Math.max(1, imgH - 1),
      layout.radiusPx,
    );
    octx.stroke();
    octx.restore();
  }

  return layout;
}
