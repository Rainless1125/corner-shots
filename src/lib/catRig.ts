/**
 * 療癒貓咪繪圖：以手繪像素底圖 (catCels) 為身體，搭配程式控制的頭、眼睛、尾巴與腿。
 *
 * - 底圖不逐格切換，而是以平滑的位移、呼吸與換姿勢時的伸縮讓它動起來；尾巴和走路的腿即時點陣化。
 * - 橘貓與虎斑沿用底圖的條紋；其他花色依「身體部位」上色，色塊不會散成雜點。
 * - 緩衝區全部重複使用，每一格畫面不配置新的大型陣列。
 * 純邏輯、不碰 DOM；座標原點在貓的腳下中央，y 往上為負，一律以面向左定義。單位為「貓像素」（房間像素的一半）。
 */
import { CELS, CEL_H, CEL_W, type Cel, type CelId } from "./catCels.ts";

export type CoatId = "orange" | "calico" | "tuxedo" | "tabby" | "white" | "black";

export interface Pt { x: number; y: number }

export type BodyCel = Exclude<CelId, `head${string}`>;
export type HeadCel = Extract<CelId, `head${string}`>;

export interface Rig {
  /** 身體朝向：1 面向左，-1 面向右；轉身時連續通過 0 */
  face: number;
  /** 離地高度（房間像素） */
  lift: number;
  body: BodyCel;
  /** 坐姿時疊上的頭；整張底圖的姿勢為 null */
  headCel: HeadCel | null;
  /** 垂直伸縮（呼吸、換姿勢時的壓縮回彈），1 為原尺寸 */
  stretch: number;
  /** 前半身與後半身的位移，腳底固定不動 */
  front: Pt;
  rear: Pt;
  head: Pt; headA: number;
  gazeX: number; gazeY: number;
  /** 眼睛張開程度 0..1；pupil 大於 0.5 時睜大眼 */
  eye: number; pupil: number;
  tailA: number; tailCurl: number; tailLen: number;
  footNF: Pt; footFF: Pt; footNH: Pt; footFH: Pt;
}

/** 一個房間像素等於幾個貓像素 */
export const SCALE = 2;
export const GRID_W = 144;
export const GRID_H = 120;
export const ORIGIN_X = 72;
export const ORIGIN_Y = 112;

export const M = {
  none: 0, outline: 1, base: 2, baseS: 3, light: 4, lightS: 5,
  a: 6, aS: 7, b: 8, bS: 9, pink: 10, iris: 11, pupil: 12, glint: 13, line: 14, mouth: 15, gape: 16,
} as const;

/** 1 頭、2 下巴、3 背、4 肚子 */
export type PartId = 0 | 1 | 2 | 3 | 4;

export interface CatGrid {
  mat: Uint8Array;
  part: Uint8Array;
}

export const createGrid = (): CatGrid => ({ mat: new Uint8Array(GRID_W * GRID_H), part: new Uint8Array(GRID_W * GRID_H) });

export interface CoatColors {
  outline: string; line: string;
  base: string; baseS: string; light: string; lightS: string;
  a: string; aS: string; b: string; bS: string;
  pink: string; iris: string; pupil: string;
}

export const COAT_COLORS: Record<CoatId, CoatColors> = {
  orange: { outline: "#4A260C", line: "#8A4A1E", base: "#F2A23F", baseS: "#DB8733", light: "#FDE8BA", lightS: "#E0B684", a: "#CE702A", aS: "#CE702A", b: "#CE702A", bS: "#CE702A", pink: "#F69688", iris: "#3A1D0C", pupil: "#2A1608" },
  calico: { outline: "#4A3634", line: "#BFAFA2", base: "#FFFAF2", baseS: "#E6DACB", light: "#FFFFFF", lightS: "#EADFD2", a: "#EE9145", aS: "#D47830", b: "#4B4450", bS: "#393340", pink: "#F5A0AA", iris: "#D9A32E", pupil: "#2A1E24" },
  tuxedo: { outline: "#14151E", line: "#1B1D28", base: "#3E4256", baseS: "#2F3244", light: "#FBFCFF", lightS: "#D5DBE8", a: "#3E4256", aS: "#2F3244", b: "#3E4256", bS: "#2F3244", pink: "#F29AAA", iris: "#F2C230", pupil: "#14151E" },
  tabby: { outline: "#2C303C", line: "#6D768A", base: "#B3BBC9", baseS: "#97A0B1", light: "#F5F7FB", lightS: "#D3DAE5", a: "#7A849A", aS: "#7A849A", b: "#7A849A", bS: "#7A849A", pink: "#F0A0AC", iris: "#5DBB63", pupil: "#1E222C" },
  white: { outline: "#5B6377", line: "#B9C3D6", base: "#FCFDFF", baseS: "#DEE5F1", light: "#FFFFFF", lightS: "#E4EAF4", a: "#FCFDFF", aS: "#DEE5F1", b: "#FCFDFF", bS: "#DEE5F1", pink: "#F7A8B6", iris: "#4FB0E8", pupil: "#26324A" },
  black: { outline: "#0E0F16", line: "#171923", base: "#343849", baseS: "#262937", light: "#444A5F", lightS: "#343849", a: "#343849", aS: "#262937", b: "#343849", bS: "#262937", pink: "#D98495", iris: "#F6D040", pupil: "#0E0F16" },
};

const isStriped = (c: CoatId) => c === "orange" || c === "tabby";

// ── 花紋：各部位座標 → 毛色（橘貓與虎斑直接用底圖的條紋） ──────

/** 頭：以兩眼中間為原點，x 向右、y 向下，臉寬約 ±17 */
function headCoat(c: CoatId, x: number, y: number): number {
  if (c === "calico") {
    if (x > 2.5 && y < 4.5) return M.a;
    if (x < -5 && y < -2.5) return M.b;
  }
  if (c === "tuxedo" && y > -9 && Math.abs(x) < 1.6 + Math.max(0, y + 9) * 0.22) return M.light;
  return M.base;
}

/** 正面坐姿的身體：x 以身體中線為 0，y 為底圖列 */
function sitCoat(c: CoatId, x: number, y: number): number {
  if (c === "calico") {
    if ((x - 20) ** 2 / 150 + (y - 53) ** 2 / 170 < 1) return M.a;
    if ((x + 20) ** 2 / 120 + (y - 44) ** 2 / 90 < 1) return M.b;
  }
  return M.base;
}

/** 側面軀幹：u 由胸口 0 到屁股 1，v 由背 -1 到肚子 1 */
function bodyCoat(c: CoatId, u: number, v: number): number {
  if (c === "calico") {
    if ((u - 1.2) ** 2 / 0.3 + (v + 0.35) ** 2 / 1.1 < 1) return M.a; // 圓心在屁股外側，色塊會一路延伸到邊緣
    if ((u - 0.3) ** 2 / 0.05 + (v + 0.8) ** 2 / 0.6 < 1) return M.b;
  }
  return M.base;
}

/** 四肢：t 由根部 0 到腳掌 1；band 為條紋位置 */
function legCoat(c: CoatId, t: number, front: boolean, near: boolean, band: boolean): number {
  switch (c) {
    case "orange":
    case "tabby": return t > 0.8 ? M.light : near && band ? M.a : M.base;
    case "tuxedo": return t > (front ? 0.7 : 0.8) ? M.light : M.base;
    case "calico": return !front && near && t < 0.72 ? M.a : front && !near && t < 0.62 ? M.b : M.base;
    default: return M.base;
  }
}

/** 尾巴：t 為比例，d 為離根部的距離 */
function tailCoat(c: CoatId, t: number, d: number): number {
  switch (c) {
    case "orange": return t > 0.78 ? M.light : (d + 3) % 8.4 < 3.6 ? M.a : M.base;
    case "tabby": return t > 0.84 || (d + 3) % 8.4 < 3.6 ? M.a : M.base;
    case "tuxedo": return t > 0.82 ? M.light : M.base;
    case "calico": return t < 0.45 ? M.a : M.b;
    default: return M.base;
  }
}

const SHADE = new Uint8Array(64).map((_, i) => i);
SHADE[M.base] = M.baseS; SHADE[M.light] = M.lightS; SHADE[M.a] = M.aS; SHADE[M.b] = M.bS;

// ── 即時點陣化的部位 ──────────────────────────────────────

const scratch = new Uint8Array(GRID_W * GRID_H);
type Shader = (x: number, y: number) => number; // 回傳材質，0 表示不在形狀內

/** 畫一個形狀；innerFrom 以下（y 較大）與既有毛色相接的地方描線 */
function paint(g: CatGrid, part: PartId, x0: number, y0: number, x1: number, y1: number, fn: Shader, innerFrom: number) {
  const ax = Math.max(2, Math.floor(x0 + ORIGIN_X)), bx = Math.min(GRID_W - 3, Math.ceil(x1 + ORIGIN_X));
  const ay = Math.max(2, Math.floor(y0 + ORIGIN_Y)), by = Math.min(ORIGIN_Y - 2, Math.ceil(y1 + ORIGIN_Y)); // 最後一列留給腳底輪廓
  if (ax > bx || ay > by) return;
  for (let j = ay - 1; j <= by + 1; j++) for (let i = ax - 1; i <= bx + 1; i++) {
    scratch[j * GRID_W + i] = j < ay || j > by || i < ax || i > bx ? 0 : fn(i + 0.5 - ORIGIN_X, j + 0.5 - ORIGIN_Y);
  }
  for (let j = ay - 1; j <= by + 1; j++) for (let i = ax - 1; i <= bx + 1; i++) {
    const k = j * GRID_W + i;
    if (g.mat[k] >= 32) continue; // 腿不蓋過圍巾、領結等配件
    if (scratch[k]) { g.mat[k] = scratch[k]; g.part[k] = part; }
    else if (j - ORIGIN_Y >= innerFrom && g.mat[k]
      && ((i >= ax && scratch[k - 1]) || (i <= bx && scratch[k + 1]) || (j >= ay && scratch[k - GRID_W]) || (j <= by && scratch[k + GRID_W]))) g.mat[k] = M.outline;
  }
}

const CURVE_N = 22;
const curveX = new Float64Array(CURVE_N + 1), curveY = new Float64Array(CURVE_N + 1), radius = new Float64Array(CURVE_N + 1);

/** 走路的腿：大腿往下收細，圓腳掌 */
function drawLimb(g: CatGrid, c: CoatId, rx: number, ry: number, fx: number, fy: number, bend: number, front: boolean, near: boolean, dir: number) {
  const mx = (rx + fx) / 2 + bend, my = (ry + fy) / 2;
  const thigh = near ? (front ? 4.6 : 6.6) : 4.4, ankle = near ? 3.2 : 2.9;
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const t = i / n, q = 1 - t;
    curveX[i] = q * q * rx + 2 * q * t * mx + t * t * fx;
    curveY[i] = q * q * ry + 2 * q * t * my + t * t * fy;
    radius[i] = ankle + (thigh - ankle) * q ** 1.6;
  }
  const px = fx - 0.9 * dir, py = fy - 3.2;
  const striped = isStriped(c);
  paint(g, front ? 4 : 3, Math.min(rx, mx, fx) - 7, Math.min(ry, fy) - 7, Math.max(rx, mx, fx) + 7, fy, (x, y) => {
    const ex = (x - px) / 4.3, ey = (y - py) / 2.9;
    if (ex * ex + ey * ey <= 1) {
      const toe = near && y > fy - 3.4 && y < fy - 1.6 && (Math.abs(x - px + 1.6 * dir) < 0.5 || Math.abs(x - px - 1.2 * dir) < 0.5);
      const m = legCoat(c, 1, front, near, false);
      return toe || !near ? SHADE[m] : m;
    }
    let best = 99, bt = 0, side = 0;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const ux = x - curveX[i], uy = y - curveY[i];
      const d = Math.sqrt(ux * ux + uy * uy) - radius[i];
      if (d < best) { best = d; bt = t; side = (x - curveX[i]) * dir; }
    }
    if (best > 0 || y > fy - 0.5) return 0;
    const m = legCoat(c, bt, front, near, side > -0.8 && ((bt > 0.44 && bt < 0.54) || (bt > 0.64 && bt < 0.72)));
    return near ? m : striped && m === M.base ? M.a : SHADE[m];
  }, near ? -17 : 99);
}

function drawTail(g: CatGrid, r: Rig, rx: number, ry: number, c: CoatId, t0: number, amp: number) {
  const n = CURVE_N, seg = r.tailLen / n;
  let x = rx, y = ry, ang = r.tailA, x0 = x, x1 = x, y0 = y, y1 = y;
  curveX[0] = x; curveY[0] = y;
  for (let i = 1; i <= n; i++) {
    const k = i / n;
    ang += r.tailCurl / n + Math.sin(t0 * 0.0026 - k * 2.4) * amp * k * 0.09;
    x += Math.cos(ang) * seg * r.face;
    y += Math.sin(ang) * seg;
    curveX[i] = x; curveY[i] = Math.min(y, -4.4);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  paint(g, 3, x0 - 5, y0 - 5, x1 + 5, y1 + 5, (px, py) => {
    let best = 99, bi = 0;
    for (let i = 0; i <= n; i++) {
      const ux = px - curveX[i], uy = py - curveY[i], d = ux * ux + uy * uy;
      if (d < best) { best = d; bi = i; }
    }
    const w = bi > n - 4 ? 3.7 : 3.3; // 尾尖略圓
    return best <= w * w ? tailCoat(c, bi / n, bi * seg) : 0;
  }, -99);
}

// ── 底圖資訊（畫布座標） ───────────────────────────────────

interface CelInfo {
  /** 兩眼中間、頭頂（皇冠底）、脖子與頭的傾斜角；脖子被擋住的姿勢不畫頸部配件 */
  eyes?: Pt; top?: Pt; neck?: Pt; angle?: number;
  /** 脊椎（胸口 → 屁股）與半徑 */
  spine?: readonly [number, number, number, number, number];
  bellyUp?: boolean;
  /** 程式畫的尾巴從哪裡長出來 */
  tail?: Pt;
  /** 底圖已畫好的尾巴範圍；tip 右側為根部 */
  drawnTail?: { x: number; y: number; x2: number; y2: number; tip: number };
}

const P = (x: number, y: number): Pt => ({ x, y });
const FRONT: CelInfo = { eyes: P(50, 25), top: P(50, 12), neck: P(50, 37) };
const CURLED: CelInfo = { eyes: P(36, 52), top: P(30, 38), angle: -0.2, spine: [51, 49, 77, 51, 18], drawnTail: { x: 51, y: 60, x2: 51, y2: 60, tip: 66 } };
const SUPINE: CelInfo = { eyes: P(22, 51), top: P(9, 52), neck: P(35, 53), angle: -1.5, spine: [37, 58, 77, 56, 13], bellyUp: true, drawnTail: { x: 84, y: 28, x2: 81, y2: 52, tip: 200 } };

export const CEL_INFO: Record<CelId, CelInfo> = {
  sit: { tail: P(68, 57) },
  headOpen: FRONT, headHappy: FRONT, headYawn: FRONT, headMeow: FRONT,
  headFlat: { eyes: P(50, 28), top: P(50, 13), neck: P(50, 41) },
  headChin: { eyes: P(49, 18), top: P(49, 10), neck: P(50, 37) },
  headTilt: { eyes: P(45, 26), top: P(41, 14), neck: P(50, 40), angle: -0.34 },
  walk: { eyes: P(30, 33), top: P(32, 21), neck: P(37, 46), spine: [41, 42, 77, 42, 14], tail: P(79, 33) },
  eat: { eyes: P(26, 58), top: P(25, 41), angle: -0.3, spine: [42, 49, 78, 47, 14], tail: P(86, 42) },
  bow: { eyes: P(33, 43), top: P(33, 31), neck: P(33, 55), spine: [51, 52, 77, 36, 15], tail: P(80, 23) },
  crouch: { eyes: P(31, 51), top: P(31, 38), neck: P(34, 63), spine: [53, 55, 73, 53, 15], tail: P(82, 62) },
  leap: { eyes: P(29, 35), top: P(31, 23), neck: P(34, 48), spine: [46, 49, 76, 49, 13], tail: P(79, 40) },
  sleep: CURLED, peek: CURLED,
  groom: { eyes: P(32, 31), top: P(33, 14), spine: [45, 46, 63, 56, 17], drawnTail: { x: 75, y: 55, x2: 67, y2: 62, tip: 200 } },
  belly1: SUPINE, belly2: SUPINE,
};

// ── 配件 ─────────────────────────────────────────────────
export type AccessoryId = "none" | "bell" | "bow" | "scarf" | "glasses" | "crown";

/** 材質 32 起為配件色 */
export const ACC_COLORS = {
  y: "#FACC15", h: "#FEF08A", d: "#CA8A04", r: "#E11D48", R: "#9F1239", p: "#FB7185",
  c: "#38BDF8", f: "#111827", l: "#1E293B", g: "#93C5FD", w: "#FEF2F2", k: "#FCA5A5",
} as const;
export const ACC_KEYS = Object.keys(ACC_COLORS) as Array<keyof typeof ACC_COLORS>;

/** 以錨點為原點：x 置中，y 為第一列相對錨點的位置 */
const ACC_ART: Record<Exclude<AccessoryId, "none">, { at: "top" | "eyes" | "neck"; y: number; art: readonly string[] }> = {
  crown: { at: "top", y: -8, art: [
    "h.......h.......h", "y.......y.......y", "yy.....yyy.....yy", "yyy...yyhyy...yyy", "yyyy.yyyhyyy.yyyy",
    "yyyyyyyyyyyyyyyyy", "yyycyyyyryyyycyyy", "yyyyyyyyyyyyyyyyy", "ddddddddddddddddd"] },
  glasses: { at: "eyes", y: -3, art: [
    "fffffffffffffffffffffffff", "flggllllf.......flggllllf", "fggllllff.......fggllllff", "fgllllglf.......fgllllglf", "fllllglff.......fllllglff", ".fffffff.........fffffff."] },
  bell: { at: "neck", y: -1, art: [
    "rrrrrrrrrrrrrrrrrrrrrrr", "RRRRRRRRRyyyyyRRRRRRRRR", "........yhhyyyy........", "........yhyyyyy........", "........ddddddd........", "........yyyfyyy........", ".........yyfyy........."] },
  bow: { at: "neck", y: -3, art: [
    "rrr...............rrr", "rpprr...........rrppr", "rppprrr.......rrrpppr", "rpppprrrRRRRRrrrppppr", "rppppprrRpRRRrrpppppr", "rpppprrrRRRRRrrrppppr", "rppprrr.......rrrpppr", "rpprr...........rrppr", "rrr...............rrr"] },
  scarf: { at: "neck", y: -2, art: [
    "rrrrwwwwrrrrwwwwrrrrwwwwrrr", "rrrrwwwwrrrrwwwwrrrrwwwwrrr", "rrrrwwwwrrrrwwwwrrrrwwwwrrr", "RRRRkkkkRRRRkkkkRRRRkkkkRRR",
    "................rrrrrrr....", "................rrrrrrr....", "................wwwwwww....", "................wwwwwww....", "................rrrrrrr....", "................rrrrrrr....", "................w.w.w.w...."] },
};

function accessoryAt(cel: CelId, acc: AccessoryId, col: number, row: number): number {
  if (acc === "none") return 0;
  const { at, y, art } = ACC_ART[acc], info = CEL_INFO[cel], o = info[at];
  if (!o) return 0;
  const co = Math.cos(info.angle ?? 0), si = Math.sin(info.angle ?? 0);
  const dx = col - o.x, dy = row - o.y;
  const c = Math.round(co * dx + si * dy) + (art[0].length >> 1), r = Math.round(-si * dx + co * dy) - y;
  const hit = (i: number, j: number) => { const ch = art[j]?.[i]; return ch && ch !== "." ? ch : ""; };
  const ch = hit(c, r);
  if (ch) return 32 + ACC_KEYS.indexOf(ch as keyof typeof ACC_COLORS);
  // 配件也描深色邊，與貓的畫風一致
  return acc !== "glasses" && (hit(c - 1, r) || hit(c + 1, r) || hit(c, r - 1) || hit(c, r + 1)) ? M.outline : 0;
}

// ── 底圖上色 ─────────────────────────────────────────────

/** 底圖像素落在哪個部位、以及部位座標下的花色 */
function region(cel: CelId, col: number, row: number, c: CoatId): { part: PartId; fur: number } {
  if (cel === "sit") {
    const x = col - 50;
    return { part: Math.abs(x) <= 12 ? 4 : 3, fur: sitCoat(c, x, row) };
  }
  const info = CEL_INFO[cel], tail = info.drawnTail;
  if (tail && ((col >= tail.x && row >= tail.y) || (col >= tail.x2 && row >= tail.y2))) {
    return { part: 3, fur: c === "calico" ? (col > tail.tip ? M.a : M.b) : M.base };
  }
  if (info.eyes) {
    const angle = info.angle ?? 0, dx = col - info.eyes.x, dy = row - info.eyes.y;
    const x = Math.cos(angle) * dx + Math.sin(angle) * dy, y = -Math.sin(angle) * dx + Math.cos(angle) * dy;
    if (cel.startsWith("head") || (x * x) / 380 + ((y + 2) * (y + 2)) / 260 <= 1 || (y < -8 && y > -23 && Math.abs(x) < 20)) {
      return { part: y > 6 ? 2 : 1, fur: headCoat(c, x, y) };
    }
  }
  const [x0, y0, x1, y1, r] = info.spine!;
  const ax = x1 - x0, ay = y1 - y0, len2 = ax * ax + ay * ay;
  const u = ((col - x0) * ax + (row - y0) * ay) / len2;
  let v = ((col - x0) * -ay + (row - y0) * ax) / Math.sqrt(len2) / r;
  if (info.bellyUp) v = -v;
  return { part: info.bellyUp ? 4 : cel === "sleep" || cel === "peek" ? 3 : v > 0.15 ? 4 : 3, fur: bodyCoat(c, u, v) };
}

interface Baked { mat: Uint8Array; part: Uint8Array }
const cache = new Map<CelId, Baked>();
let cacheKey = "";

const FIXED: Record<string, number> = { o: M.outline, k: M.pink, w: M.glint, e: M.pupil, i: M.iris, r: M.gape, t: M.mouth };

/** 把底圖、花色、配件合成材質表。只保留目前這組花色與配件，換裝時整批丟掉重算 */
function bake(cel: CelId, c: CoatId, acc: AccessoryId): Baked {
  const key = `${c}/${acc}`;
  if (key !== cacheKey) { cache.clear(); cacheKey = key; }
  const hit = cache.get(cel);
  if (hit) return hit;
  const src: Cel = CELS[cel];
  const at = (x: number, y: number) => src.rows[y - src.y]?.[x - src.x] ?? ".";
  const mat = new Uint8Array(CEL_W * CEL_H), part = new Uint8Array(CEL_W * CEL_H);
  const striped = isStriped(c);
  // 沒有條紋的花色改用邊緣陰影保留立體感
  const rim = (x: number, y: number) => {
    for (let d = 1; d <= 2; d++) if (at(x + d, y) === "o") return at(x + d + 1, y) === ".";
    return at(x, y + 1) === "o" && at(x, y + 2) === ".";
  };
  for (let y = 0; y < CEL_H; y++) for (let x = 0; x < CEL_W; x++) {
    const k = y * CEL_W + x, ch = at(x, y);
    if (ch !== ".") {
      const { part: p, fur } = region(cel, x, y, c);
      part[k] = p;
      if (FIXED[ch]) mat[k] = FIXED[ch];
      else if (ch === "l" || ch === "m") {
        const own = fur !== M.base && fur !== M.light && p === 3; // 花斑蓋過背側與尾巴的淺色毛
        mat[k] = own ? fur : ch === "l" ? M.light : M.lightS;
      } else if (striped) mat[k] = ch === "s" ? M.a : M.base;
      else mat[k] = rim(x, y) ? SHADE[fur] : fur;
    }
    const a = accessoryAt(cel, acc, x, y);
    if (a) mat[k] = a;
  }
  const baked = { mat, part };
  cache.set(cel, baked);
  return baked;
}

const smooth = (t: number) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };

/** 小幅伸縮時增減哪一列（避開五官） */
const BREATH_ROW: Partial<Record<BodyCel, number>> = { sleep: -25, peek: -25, belly1: -16, belly2: -16 };

const colAt = new Float64Array(GRID_W), shiftX = new Float64Array(GRID_W), shiftY = new Float64Array(GRID_W);

/** 貼上身體底圖：前後半身可各自位移，越靠近腳底動得越少 */
function drawBody(g: CatGrid, r: Rig, src: Baked) {
  const dir = r.face >= 0 ? 1 : -1, sx = Math.max(0.35, Math.abs(r.face)) * dir, lift = r.lift * SCALE;
  const breath = Math.round((r.stretch - 1) * 44), pivot = BREATH_ROW[r.body] ?? -20;
  const scaled = Math.abs(r.stretch - 1) > 0.08;
  const top = Math.max(1, Math.floor(ORIGIN_Y - lift - CEL_H * Math.max(1, r.stretch) - 20));
  for (let i = 1; i < GRID_W - 1; i++) {
    colAt[i] = (i + 0.5 - ORIGIN_X) / sx + CEL_W / 2;
    const w = smooth((colAt[i] - 36) / 30);
    shiftX[i] = r.front.x + (r.rear.x - r.front.x) * w;
    shiftY[i] = r.front.y + (r.rear.y - r.front.y) * w;
  }
  const { mat, part } = src, outMat = g.mat, outPart = g.part;
  for (let j = top; j < ORIGIN_Y; j++) {
    // 腳底為 0，往上為負。小幅伸縮（呼吸）整段平移、只增減一列，輪廓線才不會忽粗忽細
    const y = j + 0.5 - ORIGIN_Y + lift;
    const h = scaled ? y / r.stretch : y < pivot ? Math.min(pivot, y + breath) : y;
    const up = Math.max(0, Math.min(1, (-h - 8) / 12));
    for (let i = 1; i < GRID_W - 1; i++) {
      const cx = colAt[i] - shiftX[i] * up, cy = h + CEL_H - shiftY[i] * up;
      if (!(cx >= 0 && cx < CEL_W && cy >= 0 && cy < CEL_H)) continue;
      const c = cx | 0, q = cy | 0;
      const s = q * CEL_W + c, m = mat[s];
      if (!m) continue;
      const k = j * GRID_W + i;
      outMat[k] = m;
      outPart[k] = part[s];
    }
  }
}

const EYE = [".iii.", "iweei", "ieeei", "ieeei", ".iii."] as const;
const EYE_BIG = [".eee.", "eweee", "eeeee", "eeeee", "ieeei", ".iii."] as const;
const EYES = [42.5, 57.5];
const EYE_Y = 24.5;
/** 歪頭超過一半時改用手繪的歪頭圖 */
const TILT = 0.34;
const NECK_X = 50, NECK_Y = 36;

const votes = new Float32Array(64);

/** 坐姿的頭：以脖子為軸轉動，眼睛另外畫才能連續轉動視線 */
function drawHead(g: CatGrid, r: Rig, coat: CoatId, acc: AccessoryId) {
  let cel = r.headCel!, angle = r.headA;
  if (cel === "headOpen" && r.eye < 0.45) cel = "headHappy";
  if (cel === "headOpen" && angle < -TILT * 0.55) { cel = "headTilt"; angle += TILT; }
  const src = bake(cel, coat, acc).mat;
  const dir = r.face >= 0 ? 1 : -1, sx = Math.max(0.55, Math.abs(r.face)) * dir, lift = r.lift * SCALE;
  const ox = Math.round(r.head.x), oy = Math.round(r.head.y - (r.stretch - 1) * 44);
  const co = Math.cos(angle), si = Math.sin(angle);
  const turned = Math.abs(angle) > 0.03, n = turned ? 3 : 1;
  const y0 = Math.max(1, Math.floor(ORIGIN_Y - CEL_H + oy - lift) - 6), y1 = Math.min(ORIGIN_Y, Math.ceil(ORIGIN_Y - CEL_H + 60 + oy - lift));
  for (let j = y0; j < y1; j++) for (let i = 20; i < GRID_W - 20; i++) {
    let best = 0, top = 0, bx = 0;
    if (turned) votes.fill(0);
    for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
      const dx = (i + (a + 0.5) / n - ORIGIN_X) / sx + CEL_W / 2 - ox - NECK_X, dy = j + (b + 0.5) / n - ORIGIN_Y + lift + CEL_H - oy - NECK_Y;
      const c = Math.floor(co * dx + si * dy + NECK_X), q = Math.floor(-si * dx + co * dy + NECK_Y);
      const m = c < 0 || c >= CEL_W || q < 0 || q >= CEL_H ? 0 : src[q * CEL_W + c];
      if (!turned) { best = m; bx = q; break; }
      votes[m] += m === M.outline ? 1.25 : 1; // 輪廓略優先，轉動時線條不斷
      if (votes[m] > top) { top = votes[m]; best = m; bx = q; }
    }
    if (!best) continue;
    const k = j * GRID_W + i;
    g.mat[k] = best;
    g.part[k] = bx > (CEL_INFO[cel].eyes?.y ?? 25) + 5 ? 2 : 1;
  }
  if ((cel !== "headOpen" && cel !== "headMeow") || acc === "glasses") return;
  // 眼睛保持方正，只移動位置
  const art = r.pupil > 0.5 ? EYE_BIG : EYE;
  const gx = Math.round(r.gazeX * 2) * dir, gy = Math.round(r.gazeY * 1.6);
  for (const ex of EYES) {
    const dx = ex - NECK_X, dy = EYE_Y - NECK_Y;
    const cx = (co * dx - si * dy + NECK_X + ox - CEL_W / 2) * sx + ORIGIN_X, cy = si * dx + co * dy + NECK_Y + oy - CEL_H - lift + ORIGIN_Y;
    const px = Math.round(cx - 2.5) + gx * dir, py = Math.round(cy - 2.5) + gy;
    for (let e = 0; e < art.length; e++) for (let i = 0; i < 5; i++) {
      const k = (py + e) * GRID_W + px + i;
      if (art[e][i] !== "." && g.mat[k]) g.mat[k] = FIXED[art[e][i]];
    }
  }
}

/** 補外輪廓：毛色直接碰到透明的地方描一圈，底圖原有的輪廓不加粗 */
function outline(g: CatGrid) {
  const src = scratch;
  src.set(g.mat);
  for (let y = 1; y < GRID_H - 1; y++) for (let x = 1; x < GRID_W - 1; x++) {
    const k = y * GRID_W + x;
    if (src[k]) continue;
    const a = src[k - 1], b = src[k + 1], c = src[k - GRID_W], d = src[k + GRID_W];
    if ((a > 1 && a < 32) || (b > 1 && b < 32) || (c > 1 && c < 32) || (d > 1 && d < 32)) g.mat[k] = M.outline;
  }
}

/** 畫出一格。傳入 out 可重複使用同一塊緩衝區 */
export function rasterCat(r: Rig, coat: CoatId, t: number, tailAmp = 1, acc: AccessoryId = "none", out: CatGrid = createGrid()): CatGrid {
  const g = out;
  g.mat.fill(0);
  g.part.fill(0);
  const f = r.face, dir = f >= 0 ? 1 : -1, lift = r.lift * SCALE;
  const info = CEL_INFO[r.body];
  if (info.tail) {
    drawTail(g, r, (info.tail.x - CEL_W / 2 + r.rear.x) * f, (info.tail.y - CEL_H) * r.stretch + r.rear.y - lift, coat, t, tailAmp);
  }
  const leg = (rx: number, foot: Pt, bend: number, front: boolean, near: boolean) =>
    drawLimb(g, coat, rx * f, -23 + (front ? r.front.y : r.rear.y) - lift, foot.x * f, foot.y - lift, bend * f, front, near, dir);
  const legs = r.body === "walk";
  if (legs) {
    leg(-10, r.footFF, 0.6, true, false);
    leg(21, r.footFH, 1.6, false, false);
  }
  drawBody(g, r, bake(r.body, coat, acc));
  if (legs) {
    leg(24, r.footNH, 1.8, false, true);
    leg(-6, r.footNF, 0.6, true, true);
  }
  if (r.headCel) drawHead(g, r, coat, acc);
  outline(g);
  return g;
}

export const SIT: Rig = {
  face: 1, lift: 0, body: "sit", headCel: "headOpen", stretch: 1,
  front: P(0, 0), rear: P(0, 0), head: P(0, 0), headA: 0, gazeX: 0, gazeY: 0, eye: 1, pupil: 0,
  tailA: 0.1, tailCurl: -2.2, tailLen: 34,
  // 近側與遠側的腳基準點幾乎相同，前後兩對才不會同時重疊
  footNF: P(-8, 0), footFF: P(-9, -1.5), footNH: P(24, 0), footFH: P(22, -1.5),
};
const pose = (body: BodyCel, p: Partial<Rig> = {}): Rig => ({ ...SIT, body, headCel: null, ...p });

export const STAND = pose("walk", { tailA: -0.5, tailCurl: -1.7, tailLen: 34 });
export const EAT = pose("eat", { tailA: 1.0, tailCurl: -1.2, tailLen: 30 });
export const BOW = pose("bow", { tailA: -1.2, tailCurl: -1.9, tailLen: 36 });
export const CROUCH = pose("crouch", { tailA: 0.5, tailCurl: -0.8, tailLen: 28 });
export const LEAP = pose("leap", { tailA: -0.7, tailCurl: 0.3, tailLen: 30 });
export const SLEEP = pose("sleep");
export const BELLY = pose("belly1");

/** 材質編號 → 顏色；繪圖時查表 */
export function catColorTable(coat: CoatId): string[] {
  const c = COAT_COLORS[coat];
  const table = [
    "", c.outline, c.base, c.baseS, c.light, c.lightS, c.a, c.aS, c.b, c.bS,
    c.pink, c.iris, c.pupil, "#FFFFFF", c.line, "#D76E64", "#6E2823",
  ];
  ACC_KEYS.forEach((k, i) => { table[32 + i] = ACC_COLORS[k]; });
  return table;
}
