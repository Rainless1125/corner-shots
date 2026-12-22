/**
 * 療癒貓咪繪圖：以手繪像素底圖 (catCels) 為身體，搭配骨架控制的頭、尾巴與腿。
 *
 * - 底圖不逐格切換，而是以平滑的位移、呼吸伸縮與傾斜讓它動起來；尾巴和走路的腿即時點陣化。
 * - 橘貓與虎斑沿用底圖的條紋；其他花色依「身體部位」上色，色塊不會散成雜點。
 * 純邏輯、不碰 DOM；座標原點在貓的腳下中央，y 往上為負，一律以面向左定義。
 */
import { CELS, CEL_H, CEL_W, type CelId } from "./catCels.ts";

export type CoatId = "orange" | "calico" | "tuxedo" | "tabby" | "white" | "black";

export interface Pt { x: number; y: number }

export type BodyCel = Exclude<CelId, `head${string}`>;
export type HeadCel = Extract<CelId, `head${string}`>;

export interface Rig {
  /** 身體朝向：1 面向左，-1 面向右；轉身時連續通過 0 */
  face: number;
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
  /** 尾巴根部相對於底圖定義位置的偏移、角度、捲曲與長度 */
  tailA: number; tailCurl: number; tailLen: number;
  footNF: Pt; footFF: Pt; footNH: Pt; footFH: Pt;
}

export const GRID_W = 84;
export const GRID_H = 60;
export const ORIGIN_X = 42;
export const ORIGIN_Y = 54;

export const M = {
  none: 0, outline: 1, base: 2, baseS: 3, light: 4, lightS: 5,
  a: 6, aS: 7, b: 8, bS: 9, pink: 10, iris: 11, pupil: 12, glint: 13, line: 14, mouth: 15,
} as const;

/** 1 頭、2 下巴、3 背、4 肚子 */
export type PartId = 0 | 1 | 2 | 3 | 4;

export interface CatGrid {
  mat: Uint8Array;
  part: Uint8Array;
}

export interface CoatColors {
  outline: string; line: string;
  base: string; baseS: string; light: string; lightS: string;
  a: string; aS: string; b: string; bS: string;
  pink: string; iris: string; pupil: string;
}

export const COAT_COLORS: Record<CoatId, CoatColors> = {
  orange: { outline: "#4A2B1D", line: "#A8622F", base: "#F3B364", baseS: "#DE9048", light: "#FCECD5", lightS: "#F0D6B2", a: "#C26C2F", aS: "#C26C2F", b: "#B25E26", bS: "#B25E26", pink: "#F29CA3", iris: "#261816", pupil: "#261816" },
  calico: { outline: "#4A3634", line: "#BFAFA2", base: "#FFFAF2", baseS: "#E6DACB", light: "#FFFFFF", lightS: "#EADFD2", a: "#EE9145", aS: "#D47830", b: "#4B4450", bS: "#393340", pink: "#F5A0AA", iris: "#D9A32E", pupil: "#2A1E24" },
  tuxedo: { outline: "#14151E", line: "#1B1D28", base: "#3E4256", baseS: "#2F3244", light: "#FBFCFF", lightS: "#D5DBE8", a: "#3E4256", aS: "#2F3244", b: "#3E4256", bS: "#2F3244", pink: "#F29AAA", iris: "#F2C230", pupil: "#14151E" },
  tabby: { outline: "#2C303C", line: "#6D768A", base: "#B3BBC9", baseS: "#97A0B1", light: "#F5F7FB", lightS: "#D3DAE5", a: "#69728A", aS: "#586075", b: "#69728A", bS: "#586075", pink: "#F0A0AC", iris: "#5DBB63", pupil: "#1E222C" },
  white: { outline: "#5B6377", line: "#B9C3D6", base: "#FCFDFF", baseS: "#DEE5F1", light: "#FFFFFF", lightS: "#E4EAF4", a: "#FCFDFF", aS: "#DEE5F1", b: "#FCFDFF", bS: "#DEE5F1", pink: "#F7A8B6", iris: "#4FB0E8", pupil: "#26324A" },
  black: { outline: "#0E0F16", line: "#171923", base: "#343849", baseS: "#262937", light: "#444A5F", lightS: "#343849", a: "#343849", aS: "#262937", b: "#343849", bS: "#262937", pink: "#D98495", iris: "#F6D040", pupil: "#0E0F16" },
};

// ── 花紋：各部位座標 → 毛色（橘貓與虎斑直接用底圖的條紋） ──────

/** 正面的頭：x 向右、y 向下，臉寬約 ±8、高約 ±7 */
function headCoat(c: CoatId, x: number, y: number): number {
  if (c === "calico") {
    if (x > 1.4 && y < 2) return M.a;
    if (x < -2.4 && y < -1.2) return M.b;
  }
  if (c === "tuxedo" && Math.abs(x) < 0.8 + (y + 5) * 0.2 && y > -4.5) return M.light;
  return M.base;
}

/** 側面的頭：臉朝左 */
function sideHeadCoat(c: CoatId, x: number, y: number): number {
  if (c === "calico") {
    if (x > 0.5 && y < 4) return M.a;
    if (x < 0 && y < -3.5) return M.b;
  }
  if (c === "tuxedo" && x < -4.5 && y > 1.5) return M.light;
  return M.base;
}

/** 正面坐姿的身體：x 以身體中線為 0，y 為底圖列 */
function sitCoat(c: CoatId, x: number, y: number): number {
  if (c === "calico") {
    if ((x - 9) ** 2 / 34 + (y - 28) ** 2 / 46 < 1) return M.a;
    if ((x + 9) ** 2 / 22 + (y - 23) ** 2 / 26 < 1) return M.b;
  }
  if (c === "tuxedo" && y > 32.5 && Math.abs(x) < 7) return M.light;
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

/** 四肢：t 由根部 0 到腳掌 1；front 前腳、near 靠近畫面的那隻 */
function legCoat(c: CoatId, t: number, front: boolean, near: boolean): number {
  switch (c) {
    case "orange": return t > 0.82 ? M.light : M.base;
    case "tabby": return t > 0.82 ? M.light : t > 0.42 && t < 0.56 ? M.a : M.base;
    case "tuxedo": return t > (front ? 0.62 : 0.8) ? M.light : M.base;
    case "calico": return !front && near && t < 0.7 ? M.a : front && !near && t < 0.62 ? M.b : M.base;
    default: return M.base;
  }
}

function tailCoat(c: CoatId, t: number): number {
  switch (c) {
    case "orange": return t > 0.8 ? M.light : (t * 4.5) % 1 < 0.34 && t > 0.12 ? M.baseS : M.base;
    case "tabby": return t > 0.84 ? M.a : (t * 5) % 1 < 0.42 && t > 0.12 ? M.a : M.base;
    case "tuxedo": return t > 0.84 ? M.light : M.base;
    case "calico": return t < 0.5 ? M.a : M.b;
    default: return M.base;
  }
}

const SHADE: Record<number, number> = { [M.base]: M.baseS, [M.light]: M.lightS, [M.a]: M.aS, [M.b]: M.bS };
const shade = (m: number, on: boolean) => (on ? SHADE[m] ?? m : m);

// ── 點陣化 ───────────────────────────────────────────────

type Shader = (x: number, y: number) => number; // 回傳材質，0 表示不在形狀內

function paint(g: CatGrid, part: PartId, x0: number, y0: number, x1: number, y1: number, fn: Shader, innerFrom: number) {
  const ax = Math.max(1, Math.floor(x0 + ORIGIN_X)), bx = Math.min(GRID_W - 2, Math.ceil(x1 + ORIGIN_X));
  const ay = Math.max(1, Math.floor(y0 + ORIGIN_Y)), by = Math.min(ORIGIN_Y - 1, Math.ceil(y1 + ORIGIN_Y)); // 地板以下不畫
  const w = bx - ax + 3, h = by - ay + 3;
  if (w <= 2 || h <= 2) return;
  const tmp = new Uint8Array(w * h);
  for (let j = ay; j <= by; j++) for (let i = ax; i <= bx; i++) tmp[(j - ay + 1) * w + i - ax + 1] = fn(i + 0.5 - ORIGIN_X, j + 0.5 - ORIGIN_Y);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * w + i, gi = (j + ay - 1) * GRID_W + i + ax - 1;
    if (tmp[k]) { g.mat[gi] = tmp[k]; g.part[gi] = part; }
    else if (j + ay - 1 - ORIGIN_Y >= innerFrom && g.mat[gi] && g.mat[gi] !== M.outline
      && ((i > 0 && tmp[k - 1]) || (i < w - 1 && tmp[k + 1]) || (j > 0 && tmp[k - w]) || (j < h - 1 && tmp[k + w]))) g.mat[gi] = M.line;
  }
}

function drawLimb(g: CatGrid, c: CoatId, root: Pt, foot: Pt, bend: number, front: boolean, near: boolean, w0: number, w1: number, toes: number) {
  const mx = (root.x + foot.x) / 2 + bend, my = (root.y + foot.y) / 2;
  const n = 14, pts: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, q = 1 - t;
    pts.push({ x: q * q * root.x + 2 * q * t * mx + t * t * foot.x, y: q * q * root.y + 2 * q * t * my + t * t * foot.y });
  }
  const x0 = Math.min(root.x, mx, foot.x) - 4, x1 = Math.max(root.x, mx, foot.x) + 4;
  paint(g, front ? 4 : 3, x0, Math.min(root.y, foot.y) - 4, x1, Math.max(root.y, foot.y) + 3, (x, y) => {
    // 腳掌：略扁、往前凸
    const fx = (x - (foot.x + toes)) / 2.4, fy = (y - (foot.y - 1.4)) / 1.7;
    if (fx * fx + fy * fy <= 1) return shade(legCoat(c, 1, front, near), !near);
    let best = 99, bt = 0;
    for (let i = 0; i <= n; i++) {
      const d = Math.hypot(x - pts[i].x, y - pts[i].y) - (w1 + (w0 - w1) * (1 - i / n) ** 1.6); // 大腿往下快速收細
      if (d < best) { best = d; bt = i / n; }
    }
    return best <= 0 && y <= Math.max(root.y, foot.y) ? shade(legCoat(c, bt, front, near), !near) : 0;
  }, near ? root.y + 1.5 : 99);
}

function drawTail(g: CatGrid, r: Rig, root: Pt, c: CoatId, t0: number, amp: number) {
  const n = 16, seg = r.tailLen / n, dir = r.face;
  let { x, y } = root, ang = r.tailA;
  const pts: Pt[] = [{ x, y }];
  for (let i = 1; i <= n; i++) {
    const k = i / n;
    ang += r.tailCurl / n + Math.sin(t0 * 0.0026 - k * 2.4) * amp * k * 0.12;
    x += Math.cos(ang) * seg * dir;
    y += Math.sin(ang) * seg;
    pts.push({ x, y: Math.min(y, -1.6) });
  }
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  paint(g, 3, Math.min(...xs) - 3, Math.min(...ys) - 3, Math.max(...xs) + 3, Math.max(...ys) + 3, (px, py) => {
    let best = 9, bt = 0;
    for (let i = 0; i <= n; i++) {
      const d = Math.hypot(px - pts[i].x, py - pts[i].y);
      if (d < best) { best = d; bt = i / n; }
    }
    return best <= 2.05 ? shade(tailCoat(c, bt), false) : 0;
  }, -99);
}

// ── 底圖資訊 ─────────────────────────────────────────────

interface CelInfo {
  /** 頭的中心；side 為側臉，angle 為側躺時的角度 */
  head?: { x: number; y: number; side?: boolean; angle?: number };
  /** 脊椎（胸口 → 屁股）與半徑；坐姿正面不用 */
  spine?: [number, number, number, number, number];
  bellyUp?: boolean;
  /** 底圖裡已畫好的尾巴範圍：左上角與尾尖起點 */
  drawnTail?: { x: number; y: number; tip: number };
  tail?: Pt;
  /** 配件錨點：中心、皇冠頂、眼睛、脖子 */
  acc?: { cx: number; crown: number; eye: number; neck: number; side?: boolean; lying?: boolean };
}

export const CEL_INFO: Record<CelId, CelInfo> = {
  sit: { tail: { x: 31, y: 31.5 } },
  headOpen: { head: { x: 22, y: 11 }, acc: { cx: 22, crown: 1, eye: 11, neck: 19 } },
  headHappy: { head: { x: 22, y: 11 }, acc: { cx: 22, crown: 1, eye: 11, neck: 19 } },
  headFlat: { head: { x: 21.5, y: 13 }, acc: { cx: 22, crown: 3, eye: 12, neck: 20 } },
  headChin: { head: { x: 22, y: 10 }, acc: { cx: 22, crown: 0, eye: 8, neck: 19 } },
  headYawn1: { head: { x: 22, y: 11 }, acc: { cx: 22, crown: 1, eye: 11, neck: 19 } },
  headYawn2: { head: { x: 22, y: 11 }, acc: { cx: 22, crown: 1, eye: 11, neck: 20 } },
  headMeow: { head: { x: 22, y: 11 }, acc: { cx: 22, crown: 1, eye: 11, neck: 19 } },
  walk: { head: { x: 11, y: 18, side: true }, spine: [20, 21, 40, 21, 7.5], tail: { x: 40.5, y: 16.5 }, acc: { cx: 10, crown: 9, eye: 18, neck: 24, side: true } },
  eat: { head: { x: 11, y: 20, side: true }, spine: [20, 21, 40, 21, 7.5], tail: { x: 40.5, y: 16.5 }, acc: { cx: 10, crown: 11, eye: 20, neck: 26, side: true } },
  bow: { head: { x: 20, y: 22 }, spine: [25, 27, 41, 19, 8], tail: { x: 43, y: 14 }, acc: { cx: 19, crown: 13, eye: 21, neck: 28 } },
  crouch: { head: { x: 20, y: 22 }, spine: [25, 28, 41, 25, 8], tail: { x: 43, y: 19 }, acc: { cx: 19, crown: 13, eye: 20, neck: 28 } },
  leap: { head: { x: 14, y: 12 }, spine: [21, 22, 38, 25, 7.5], tail: { x: 41, y: 18.5 }, acc: { cx: 13, crown: 4, eye: 13, neck: 20 } },
  sleep: { head: { x: 17, y: 27 }, spine: [27, 25, 40, 27, 10], drawnTail: { x: 27, y: 31, tip: 34 }, acc: { cx: 17, crown: 17, eye: 28, neck: 99 } },
  peek: { head: { x: 17, y: 27 }, spine: [27, 25, 40, 27, 10], drawnTail: { x: 27, y: 31, tip: 34 }, acc: { cx: 17, crown: 17, eye: 28, neck: 99 } },
  groom1: { head: { x: 19, y: 12 }, spine: [22, 23, 33, 29, 9], drawnTail: { x: 39, y: 29, tip: 0 }, acc: { cx: 19, crown: 4, eye: 13, neck: 99 } },
  groom2: { head: { x: 18, y: 12 }, spine: [22, 23, 33, 29, 9], drawnTail: { x: 39, y: 29, tip: 0 }, acc: { cx: 17, crown: 5, eye: 13, neck: 99 } },
  belly1: { head: { x: 11, y: 27, angle: -1.2 }, spine: [22, 27, 40, 27, 8.5], drawnTail: { x: 43, y: 31, tip: 0 }, bellyUp: true, acc: { cx: 22, crown: 1, eye: 11, neck: 19, lying: true } },
  belly2: { head: { x: 11, y: 27, angle: -1.2 }, spine: [22, 27, 40, 27, 8.5], drawnTail: { x: 43, y: 31, tip: 0 }, bellyUp: true, acc: { cx: 22, crown: 1, eye: 11, neck: 19, lying: true } },
};

// ── 配件 ─────────────────────────────────────────────────
export type AccessoryId = "none" | "bell" | "bow" | "scarf" | "glasses" | "crown";

/** 材質 32 起為配件色 */
export const ACC_COLORS = {
  y: "#FACC15", h: "#FEF08A", d: "#CA8A04", r: "#E11D48", R: "#9F1239", p: "#FB7185",
  c: "#38BDF8", f: "#111827", l: "#1E293B", g: "#93C5FD", w: "#FEF2F2", k: "#FCA5A5",
} as const;
export const ACC_KEYS = Object.keys(ACC_COLORS) as Array<keyof typeof ACC_COLORS>;

const ACC_ART: Record<Exclude<AccessoryId, "none">, { at: "crown" | "eye" | "neck"; x: number; y: number; art: string[]; side?: { x: number; art: string[] } }> = {
  crown: { at: "crown", x: -4, y: 0, art: ["h...h...h", "yy.yyy.yy", "yycyrycyy", "ddddddddd"] },
  glasses: {
    at: "eye", x: -6, y: -1, art: ["fffffffffffff", "fgllf...fgllf", "flllf...flllf", ".fff.....fff."],
    side: { x: -6, art: ["ffffffffff", "fgllf.....", "flllf.....", ".fff......"] },
  },
  bell: { at: "neck", x: -5, y: 0, art: ["rrrrrrrrrrr", "RRRRhyyRRRR", "....yyy....", "....ydd...."], side: { x: -5, art: ["rrrrrrrrrrrr", "RRhyyRRRRRRR", "..yyy.......", "..ydd......."] } },
  bow: { at: "neck", x: -4, y: -1, art: ["rr.....rr", "pprrRrrpp", "rrrrRrrrr", "rr.....rr"] },
  scarf: { at: "neck", x: -6, y: -1, art: ["rrwwrrwwrrwwr", "rrwwrrwwrrwwr", "RRkkRRkkRRkkR", "........rrr..", "........www..", "........rrr.."] },
};

function accessoryAt(cel: CelId, acc: AccessoryId, col: number, row: number): number {
  const at = CEL_INFO[cel].acc;
  if (acc === "none" || !at) return 0;
  const a = ACC_ART[acc];
  let c = col, r = row;
  if (at.lying) {
    // 頭頂朝左、下巴朝右
    c = at.cx + 27 - row;
    r = col - Math.round((27 - row) * 0.22);
  }
  const art = at.side && a.side ? a.side : a;
  const ch = art.art[r - at[a.at] - a.y]?.[c - at.cx - art.x];
  return ch && ch !== "." ? 32 + ACC_KEYS.indexOf(ch as keyof typeof ACC_COLORS) : 0;
}

// ── 底圖取色 ─────────────────────────────────────────────

const isFur = (ch: string | undefined) => ch === "b" || ch === "s" || ch === "p" || ch === "q";
const isDark = (ch: string | undefined) => ch === "s" || ch === "p" || ch === "q";

/** 底圖像素落在哪個部位、以及部位座標下的花色 */
function region(cel: CelId, col: number, row: number, c: CoatId): { part: PartId; fur: number } {
  const info = CEL_INFO[cel];
  if (cel === "sit") {
    const x = col - 22;
    return { part: Math.abs(x) <= 6 ? 4 : 3, fur: sitCoat(c, x, row) };
  }
  const tail = info.drawnTail;
  if (tail && row >= tail.y && (col >= tail.x || (row >= tail.y + 4 && col >= tail.x - 5))) return { part: 3, fur: c === "calico" ? (tail.tip && col > tail.tip ? M.a : M.b) : M.base };
  if (info.head) {
    const { angle = 0, side } = info.head;
    const dx = col - info.head.x, dy = row - info.head.y;
    const x = Math.cos(angle) * dx + Math.sin(angle) * dy, y = -Math.sin(angle) * dx + Math.cos(angle) * dy;
    const only = cel.startsWith("head");
    const reach = side ? 8.5 : 10;
    if (only || (x * x) / (reach * reach) + (y * y) / 74 <= 1 || (y < -4 && y > -12 && Math.abs(x) < reach - 1)) {
      return { part: y > 2.4 ? 2 : 1, fur: side ? sideHeadCoat(c, x, y) : headCoat(c, x, y) };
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
const cache = new Map<string, Baked>();

/** 把底圖、花色、配件合成材質表；每種組合只算一次 */
function bake(cel: CelId, c: CoatId, acc: AccessoryId): Baked {
  const key = `${cel}/${c}/${acc}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const rows: readonly string[] = CELS[cel];
  const mat = new Uint8Array(CEL_W * CEL_H), part = new Uint8Array(CEL_W * CEL_H);
  const striped = c === "orange" || c === "tabby";
  for (let y = 0; y < CEL_H; y++) for (let x = 0; x < CEL_W; x++) {
    const k = y * CEL_W + x, ch = rows[y][x];
    if (ch !== ".") {
      const { part: p, fur } = region(cel, x, y, c);
      part[k] = p;
      const mark = (i: number, j: number) => rows[y + j]?.[x + i] === "o";
      // 橘貓毛上零星的短線，換到純色或花斑上會像多一隻眼睛
      const stray = !striped && ch === "o" && p > 2 && [[-1, -1], [1, -1], [-1, 1], [1, 1], [-1, 0], [1, 0]].every(([i, j]) => !mark(i, j) && isFur(rows[y + j]?.[x + i]))
        && !(mark(0, 1) && mark(0, 2)) && !(mark(0, -1) && mark(0, -2)) && !(mark(0, 1) && mark(0, -1));
      if (stray) mat[k] = shade(fur, true);
      else if (ch === "o") mat[k] = M.outline;
      else if (ch === "k") mat[k] = M.pink;
      else if (ch === "w") mat[k] = M.glint;
      else if (ch === "e") mat[k] = rows[y - 1]?.[x] === "e" ? M.iris : M.pupil; // 上緣瞳孔、下緣虹膜
      else if (ch === "l") mat[k] = !striped && fur !== M.base && p !== 2 && p !== 4 ? fur : M.light;
      else if (striped) mat[k] = ch === "b" ? M.base : ch === "s" ? M.baseS : ch === "p" ? M.a : M.b;
      else {
        // 其他花色只留成片的陰影，去掉橘貓條紋留下的單點
        const around = [rows[y][x - 1], rows[y][x + 1], rows[y - 1]?.[x], rows[y + 1]?.[x]];
        const near = around.filter(isDark).length;
        const low = p === 4 || cel === "sit" || (p === 2 && !cel.startsWith("head"));
        mat[k] = around.every((q) => q === "l") ? M.light // 淺色肚子上的單點
          : shade(fur, low && isDark(ch) && near >= 2 && (!isFur(rows[y + 1]?.[x]) || !isFur(rows[y][x + 1])));
      }
    }
    const a = accessoryAt(cel, acc, x, y);
    if (a) mat[k] = a;
  }
  const baked = { mat, part };
  cache.set(key, baked);
  return baked;
}

const smooth = (t: number) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };

/** 貼上身體底圖：前後半身可各自位移，越靠近腳底動得越少 */
function drawBody(g: CatGrid, r: Rig, src: Baked) {
  const dir = r.face >= 0 ? 1 : -1, sx = Math.max(0.35, Math.abs(r.face)) * dir;
  const breath = Math.round((r.stretch - 1) * 20);
  // 增減的那一列要避開五官：睡覺在額頭以上、翻肚在兩眼之間
  const pivot = r.body === "sleep" || r.body === "peek" ? -14 : r.body === "belly1" || r.body === "belly2" ? -11 : -9;
  for (let j = 1; j < ORIGIN_Y; j++) for (let i = 1; i < GRID_W - 1; i++) {
    // 腳底為 0，往上為負。小幅伸縮（呼吸）整段平移、只在身體中段增減一列，輪廓線才不會忽粗忽細
    const y = j + 0.5 - ORIGIN_Y + r.lift;
    const h = Math.abs(r.stretch - 1) > 0.08 ? y / r.stretch : y < pivot ? Math.min(pivot, y + breath) : y;
    let col = (i + 0.5 - ORIGIN_X) / sx + CEL_W / 2, row = h + CEL_H - 1;
    const w = smooth((col - 18) / 16), up = Math.max(0, Math.min(1, (-h - 4) / 6));
    col -= (r.front.x + (r.rear.x - r.front.x) * w) * up;
    row -= (r.front.y + (r.rear.y - r.front.y) * w) * up;
    const c = Math.floor(col), q = Math.floor(row);
    if (c < 0 || c >= CEL_W || q < 0 || q >= CEL_H) continue;
    const m = src.mat[q * CEL_W + c];
    if (!m) continue;
    const k = j * GRID_W + i;
    g.mat[k] = m;
    g.part[k] = src.part[q * CEL_W + c];
  }
}

const EYES = [18, 25];

/** 坐姿的頭：以脖子為軸轉動，眼睛另外畫才能連續轉動視線 */
function drawHead(g: CatGrid, r: Rig, src: Baked) {
  const dir = r.face >= 0 ? 1 : -1, sx = Math.max(0.55, Math.abs(r.face)) * dir;
  const ox = Math.round(r.head.x), oy = Math.round(r.head.y - (r.stretch - 1) * 20);
  const co = Math.cos(r.headA), si = Math.sin(r.headA);
  const turned = Math.abs(r.headA) > 0.04;
  const gx = Math.round(r.gazeX * 1.3 * dir), gy = Math.round(r.gazeY * 1.2);
  const open = r.headCel === "headOpen" || r.headCel === "headMeow";
  const tall = r.pupil > 0.5 ? 3 : 2;
  const at = (col: number, row: number): number => {
    if (col < 0 || col >= CEL_W || row < 0 || row >= CEL_H) return 0;
    const m = src.mat[row * CEL_W + col];
    if (!open || turned || m >= 32) return m;
    for (const ex of EYES) {
      if (r.eye < 0.45) {
        if (row === 12 && col >= ex - 1 && col <= ex + 1) return M.outline;
      } else if (col >= ex + gx && col <= ex + 1 + gx) {
        const e = row - (13 - tall) - gy;
        if (e >= 0 && e < tall) return e === tall - 1 ? M.iris : M.pupil;
      }
    }
    return m;
  };
  const votes = new Map<number, number>();
  for (let j = 1; j < ORIGIN_Y; j++) for (let i = 1; i < GRID_W - 1; i++) {
    const n = turned ? 4 : 1;
    votes.clear();
    let best = 0, top = 0;
    for (let b = 0; b < n; b++) for (let a = 0; a < n; a++) {
      const px = (i + (a + 0.5) / n - ORIGIN_X) / sx + CEL_W / 2 - ox, py = j + (b + 0.5) / n - ORIGIN_Y + r.lift + CEL_H - 1 - oy;
      const dx = px - 22.5, dy = py - 18;
      const m = at(Math.floor(co * dx + si * dy + 22.5), Math.floor(-si * dx + co * dy + 18));
      const v = (votes.get(m) ?? 0) + (m === M.outline ? 1.2 : 1);
      votes.set(m, v);
      if (v > top) { top = v; best = m; }
    }
    if (!best) continue;
    const k = j * GRID_W + i;
    g.mat[k] = best;
    g.part[k] = j + 0.5 - ORIGIN_Y + CEL_H - 1 - oy > 13.6 ? 2 : 1;
  }
  if (!open || !turned) return;
  // 頭傾斜時眼睛保持方正，只移動位置，不會被轉成鋸齒
  for (const ex of EYES) {
    const dx = ex + 1 + gx - 22.5, dy = 13 - tall / 2 + gy - 18;
    const cx = co * dx - si * dy + 22.5, cy = si * dx + co * dy + 18;
    const x0 = Math.round((cx - CEL_W / 2 + ox) * sx + ORIGIN_X) - 1, y0 = Math.round(cy - CEL_H + 1 + oy - r.lift + ORIGIN_Y - tall / 2);
    const shut = r.eye < 0.45;
    for (let e = 0; e < (shut ? 1 : tall); e++) for (let i = shut ? -1 : 0; i < 2; i++) {
      const k = (y0 + e + (shut ? tall - 1 : 0)) * GRID_W + x0 + i;
      if (g.mat[k] && g.mat[k] < 32) g.mat[k] = shut ? M.outline : e === tall - 1 ? M.iris : M.pupil;
    }
  }
}

/** 補外輪廓：毛色直接碰到透明的地方描一圈，底圖原有的輪廓不加粗 */
function outline(g: CatGrid) {
  const src = g.mat.slice();
  const fur = (k: number) => src[k] >= M.base && src[k] < 32 && src[k] !== M.line;
  for (let y = 1; y < GRID_H - 1; y++) for (let x = 1; x < GRID_W - 1; x++) {
    const k = y * GRID_W + x;
    if (!src[k] && (fur(k - 1) || fur(k + 1) || fur(k - GRID_W) || fur(k + GRID_W))) g.mat[k] = M.outline;
  }
}

export function rasterCat(r: Rig, coat: CoatId, t: number, tailAmp = 1, acc: AccessoryId = "none"): CatGrid {
  const g: CatGrid = { mat: new Uint8Array(GRID_W * GRID_H), part: new Uint8Array(GRID_W * GRID_H) };
  const f = r.face;
  const m = (p: Pt): Pt => ({ x: p.x * f, y: p.y - r.lift });
  const info = CEL_INFO[r.body];
  if (info.tail) {
    const root = { x: info.tail.x - CEL_W / 2 + r.rear.x, y: (info.tail.y - CEL_H + 1) * r.stretch + r.rear.y };
    drawTail(g, r, m(root), coat, t, tailAmp);
  }
  const leg = (rx: number, foot: Pt, bend: number, front: boolean, near: boolean) =>
    drawLimb(g, coat, m({ x: rx, y: -10 + (front ? r.front.y : r.rear.y) }), m(foot), bend * f, front, near, near ? (front ? 2.6 : 3) : 2.2, near ? 1.9 : 1.6, -0.6 * f);
  const legs = r.body === "walk";
  if (legs) {
    leg(-9.5, r.footFF, 0.5, true, false);
    leg(9.5, r.footFH, 0.8, false, false);
  }
  drawBody(g, r, bake(r.body, coat, acc));
  if (legs) {
    leg(11, r.footNH, 0.8, false, true);
    leg(-7, r.footNF, 0.3, true, true);
  }
  if (r.headCel) drawHead(g, r, bake(r.headCel, coat, acc));
  outline(g);
  return g;
}

const P = (x: number, y: number): Pt => ({ x, y });

export const SIT: Rig = {
  face: 1, lift: 0, body: "sit", headCel: "headOpen", stretch: 1,
  front: P(0, 0), rear: P(0, 0), head: P(0, 0), headA: 0, gazeX: 0, gazeY: 0, eye: 1, pupil: 0,
  tailA: 0.15, tailCurl: -2.3, tailLen: 17,
  // 近側與遠側的腳基準點幾乎相同，前後兩對才不會同時重疊
  footNF: P(-8.5, 0), footFF: P(-9, -1), footNH: P(11, 0), footFH: P(10.5, -1),
};
const pose = (body: BodyCel, p: Partial<Rig> = {}): Rig => ({ ...SIT, body, headCel: null, ...p });

export const STAND = pose("walk", { tailA: -1.0, tailCurl: -0.9, tailLen: 14 });
export const EAT = pose("eat", { tailA: -1.0, tailCurl: -0.9, tailLen: 14 });
export const BOW = pose("bow", { tailA: -1.2, tailCurl: -1.5, tailLen: 16 });
export const CROUCH = pose("crouch", { tailA: -0.7, tailCurl: -1.4, tailLen: 15 });
export const LEAP = pose("leap", { tailA: -0.7, tailCurl: 0.2, tailLen: 14 });
export const SLEEP = pose("sleep");
export const BELLY = pose("belly1");

/** 材質編號 → 顏色；繪圖時查表 */
export function catColorTable(coat: CoatId): string[] {
  const c = COAT_COLORS[coat];
  const table = [
    "", c.outline, c.base, c.baseS, c.light, c.lightS, c.a, c.aS, c.b, c.bS,
    c.pink, c.iris, c.pupil, "#FFFFFF", c.line, "#E8808C",
  ];
  ACC_KEYS.forEach((k, i) => { table[32 + i] = ACC_COLORS[k]; });
  return table;
}
