/**
 * 療癒貓咪骨架繪圖：頭、軀幹、四肢、尾巴各自獨立，由關節位置即時點陣化成像素。
 *
 * - 姿勢之間以關節插值過渡，所以動作連續，不會一格一格跳。
 * - 花紋畫在「部位座標」上（沿著脊椎、頭部中心），怎麼動都貼在同一個位置。
 * 純邏輯、不碰 DOM；座標原點在貓的腳下中央，y 往上為負，姿勢一律以面向左定義。
 */

export type CoatId = "orange" | "calico" | "tuxedo" | "tabby" | "white" | "black";

export interface Pt { x: number; y: number }
export interface Rig {
  /** 身體朝向：1 面向左，-1 面向右；轉身時連續通過 0 */
  face: number;
  lift: number;
  chest: Pt; chestR: number;
  hip: Pt; hipR: number;
  /** 1 肚子朝下，-1 肚子朝上（翻肚） */
  roll: number;
  head: Pt; headA: number;
  ear: number;
  gazeX: number; gazeY: number;
  /** 眼睛張開程度 0..1；瞳孔放大 0..1 */
  eye: number; pupil: number;
  mouth: number;
  footNF: Pt; footFF: Pt; footNH: Pt; footFH: Pt;
  /** 後腿折起來坐著的程度 */
  haunch: number;
  tail: Pt; tailA: number; tailCurl: number; tailLen: number;
  /** 大於 0.5 時尾巴圈到身體前面 */
  tailFront: number;
}

export const GRID_W = 84;
export const GRID_H = 60;
export const ORIGIN_X = 42;
export const ORIGIN_Y = 54;

export const M = {
  none: 0, outline: 1, base: 2, baseS: 3, light: 4, lightS: 5,
  a: 6, aS: 7, b: 8, bS: 9, pink: 10, iris: 11, pupil: 12, glint: 13, line: 14, mouth: 15, lip: 16,
} as const;

export type PartId = 0 | 1 | 2 | 3 | 4; // 無、頭、軀幹、四肢、尾巴

export interface CatGrid {
  mat: Uint8Array;
  part: Uint8Array;
}

export interface CoatColors {
  outline: string; line: string;
  base: string; baseS: string; light: string; lightS: string;
  a: string; aS: string; b: string; bS: string;
  pink: string; iris: string; pupil: string; lip: string;
}

export const COAT_COLORS: Record<CoatId, CoatColors> = {
  orange: { outline: "#5A3220", line: "#B9692F", base: "#F2AE5C", baseS: "#DF9142", light: "#FFF0DA", lightS: "#EED3AE", a: "#D67F33", aS: "#BE6A27", b: "#D67F33", bS: "#BE6A27", pink: "#F09AA0", iris: "#A8692F", pupil: "#2A1A16", lip: "#9A5A34" },
  calico: { outline: "#4A3634", line: "#BFAFA2", base: "#FFFAF2", baseS: "#E6DACB", light: "#FFFFFF", lightS: "#EADFD2", a: "#EE9145", aS: "#D47830", b: "#4B4450", bS: "#393340", pink: "#F5A0AA", iris: "#D9A32E", pupil: "#2A1E24", lip: "#A08A80" },
  tuxedo: { outline: "#14151E", line: "#1B1D28", base: "#3E4256", baseS: "#2F3244", light: "#FBFCFF", lightS: "#D5DBE8", a: "#3E4256", aS: "#2F3244", b: "#3E4256", bS: "#2F3244", pink: "#F29AAA", iris: "#F2C230", pupil: "#14151E", lip: "#7A8098" },
  tabby: { outline: "#2C303C", line: "#6D768A", base: "#B3BBC9", baseS: "#97A0B1", light: "#F5F7FB", lightS: "#D3DAE5", a: "#69728A", aS: "#586075", b: "#69728A", bS: "#586075", pink: "#F0A0AC", iris: "#5DBB63", pupil: "#1E222C", lip: "#7D8598" },
  white: { outline: "#5B6377", line: "#B9C3D6", base: "#FCFDFF", baseS: "#DEE5F1", light: "#FFFFFF", lightS: "#E4EAF4", a: "#FCFDFF", aS: "#DEE5F1", b: "#FCFDFF", bS: "#DEE5F1", pink: "#F7A8B6", iris: "#4FB0E8", pupil: "#26324A", lip: "#93A0B8" },
  black: { outline: "#0E0F16", line: "#171923", base: "#343849", baseS: "#262937", light: "#444A5F", lightS: "#343849", a: "#343849", aS: "#262937", b: "#343849", bS: "#262937", pink: "#D98495", iris: "#F6D040", pupil: "#0E0F16", lip: "#14151E" },
};

// ── 花紋：各部位座標 → 毛色 ───────────────────────────────

/** 頭：x 向右、y 向下，臉寬約 ±8、高約 ±7 */
function headCoat(c: CoatId, x: number, y: number): number {
  const muzzle = (x * x) / 26 + ((y - 4.2) * (y - 4.2)) / 9 <= 1;
  switch (c) {
    case "orange":
    case "tabby":
      if (muzzle) return M.light;
      if (y < -2.2 && (Math.abs(x) < 0.8 || (Math.abs(Math.abs(x) - 3) < 0.8 && y < -3))) return M.a;
      if (Math.abs(x) > 6.2 && (Math.abs(y - 1) < 0.6 || Math.abs(y - 3.2) < 0.6)) return M.a;
      return M.base;
    case "calico":
      if (muzzle) return M.light;
      if (x > 1.4 && y < 1.6 - (x - 1.4) * 0.1) return M.a;
      if (x < -2.4 && y < -1.6 - (x + 2.4) * 0.35) return M.b;
      return M.base;
    case "tuxedo":
      if (muzzle || (Math.abs(x) < 0.7 + (y + 5) * 0.22 && y > -4)) return M.light;
      return M.base;
    case "black":
    case "white":
      return M.base;
  }
}

/** 軀幹：u 由胸口 0 到屁股 1（可略超出），v 由背 -1 到肚子 1，len 為脊椎長度（條紋間距固定，不隨姿勢擠在一起） */
function bodyCoat(c: CoatId, u: number, v: number, len: number): number {
  switch (c) {
    case "orange":
    case "tabby": {
      if (v > 0.52 || (u < -0.12 && v > -0.1)) return M.light;
      const gap = c === "tabby" ? 3.6 : 4.4;
      const k = ((1 - u) * len) / gap + 0.3;
      const f = k - Math.floor(k);
      if (u > 0.1 && u < 1.2 && v < 0.05 && f < 1.7 / gap) return M.a;
      return M.base;
    }
    case "calico": {
      const p = (u - 0.95) ** 2 / 0.13 + (v + 0.35) ** 2 / 0.6;
      if (p < 1) return M.a;
      const q = (u - 0.36) ** 2 / 0.045 + (v + 0.75) ** 2 / 0.55;
      if (q < 1) return M.b;
      return v > 0.6 ? M.light : M.base;
    }
    case "tuxedo":
      return v > 0.6 || (u < 0.08 && v > -0.25) ? M.light : M.base;
    case "black":
    case "white":
      return M.base;
  }
}

/** 四肢：t 由根部 0 到腳掌 1；front 前腳、near 靠近畫面的那隻 */
function legCoat(c: CoatId, t: number, front: boolean, near: boolean): number {
  switch (c) {
    case "orange": return t > 0.8 ? M.light : M.base;
    case "tabby": return t > 0.82 ? M.light : t > 0.42 && t < 0.56 ? M.a : M.base;
    case "tuxedo": return t > (front ? 0.62 : 0.8) ? M.light : M.base;
    case "calico": return !front && near && t < 0.7 ? M.a : front && !near && t < 0.62 ? M.b : M.base;
    default: return M.base;
  }
}

function tailCoat(c: CoatId, t: number): number {
  switch (c) {
    case "orange": return t > 0.82 ? M.light : (t * 5) % 1 < 0.36 && t > 0.12 ? M.a : M.base;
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

function paint(g: CatGrid, part: PartId, x0: number, y0: number, x1: number, y1: number, fn: Shader, inner: boolean) {
  const ax = Math.max(1, Math.floor(x0 + ORIGIN_X)), bx = Math.min(GRID_W - 2, Math.ceil(x1 + ORIGIN_X));
  const ay = Math.max(1, Math.floor(y0 + ORIGIN_Y)), by = Math.min(ORIGIN_Y - 1, Math.ceil(y1 + ORIGIN_Y)); // 地板以下不畫
  const w = bx - ax + 3, h = by - ay + 3;
  if (w <= 2 || h <= 2) return;
  const tmp = new Uint8Array(w * h);
  for (let j = ay; j <= by; j++) for (let i = ax; i <= bx; i++) tmp[(j - ay + 1) * w + i - ax + 1] = fn(i + 0.5 - ORIGIN_X, j + 0.5 - ORIGIN_Y);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * w + i, gi = (j + ay - 1) * GRID_W + i + ax - 1;
    if (tmp[k]) { g.mat[gi] = tmp[k]; g.part[gi] = part; }
    else if (inner && g.mat[gi] && g.mat[gi] !== M.outline
      && ((i > 0 && tmp[k - 1]) || (i < w - 1 && tmp[k + 1]) || (j > 0 && tmp[k - w]) || (j < h - 1 && tmp[k + w]))) g.mat[gi] = M.line;
  }
}

function drawTorso(g: CatGrid, r: Rig, c: CoatId) {
  const a = r.chest, b = r.hip;
  const dx = b.x - a.x, dy = b.y - a.y;
  const L2 = Math.max(0.01, dx * dx + dy * dy), L = Math.sqrt(L2);
  const R = Math.max(a === b ? 0 : r.chestR, r.hipR) + 1;
  // 背的法線：面向左右都要朝上
  const side = r.face >= 0 ? 1 : -1;
  paint(g, 2, Math.min(a.x, b.x) - R, Math.min(a.y, b.y) - R, Math.max(a.x, b.x) + R, Math.max(a.y, b.y) + R, (x, y) => {
    const u = ((x - a.x) * dx + (y - a.y) * dy) / L2;
    const cu = Math.max(0, Math.min(1, u));
    const px = x - (a.x + dx * cu), py = y - (a.y + dy * cu);
    const e = cu * cu * (3 - 2 * cu);
    const rad = r.chestR + (r.hipR - r.chestR) * e - Math.sin(Math.PI * cu) * 0.25;
    if (px * px + py * py > rad * rad) return 0;
    const over = u < 0 ? (u * L) / r.chestR * 0.35 : u > 1 ? 1 + ((u - 1) * L) / r.hipR * 0.35 : u;
    let v = (((x - a.x) * -dy + (y - a.y) * dx) / L / rad) * side;
    v = r.roll >= 0 ? v / Math.max(0.35, r.roll) : v / Math.min(-0.35, r.roll);
    const low = y - (a.y + dy * cu) > rad * 0.5;
    return shade(bodyCoat(c, over, v, L), low);
  }, true);
}

function drawLimb(g: CatGrid, c: CoatId, root: Pt, foot: Pt, bend: number, front: boolean, near: boolean, w0: number, w1: number, toes: number) {
  const mx = (root.x + foot.x) / 2 + bend, my = (root.y + foot.y) / 2;
  const n = 14, pts: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, q = 1 - t;
    pts.push({ x: q * q * root.x + 2 * q * t * mx + t * t * foot.x, y: q * q * root.y + 2 * q * t * my + t * t * foot.y });
  }
  const x0 = Math.min(root.x, mx, foot.x) - 4, x1 = Math.max(root.x, mx, foot.x) + 4;
  paint(g, 3, x0, Math.min(root.y, foot.y) - 4, x1, Math.max(root.y, foot.y) + 3, (x, y) => {
    // 腳掌：略扁、往前凸
    const fx = (x - (foot.x + toes)) / 2.7, fy = (y - (foot.y - 1.4)) / 1.9;
    if (fx * fx + fy * fy <= 1) return shade(legCoat(c, 1, front, near), !near);
    let best = 99, bt = 0;
    for (let i = 0; i <= n; i++) {
      const d = Math.hypot(x - pts[i].x, y - pts[i].y) - (w0 + (w1 - w0) * (i / n));
      if (d < best) { best = d; bt = i / n; }
    }
    return best <= 0 && y <= Math.max(root.y, foot.y) ? shade(legCoat(c, bt, front, near), !near) : 0;
  }, near);
}

function drawTail(g: CatGrid, r: Rig, c: CoatId, t0: number, amp: number) {
  const n = 16, seg = r.tailLen / n;
  let { x, y } = r.tail, ang = r.tailA;
  const pts: Pt[] = [{ x, y }];
  for (let i = 1; i <= n; i++) {
    const k = i / n;
    ang += r.tailCurl / n + Math.sin(t0 * 0.0026 - k * 2.4) * amp * k * 0.12;
    x += Math.cos(ang) * seg * r.face;
    y += Math.sin(ang) * seg;
    pts.push({ x, y: Math.min(y, -1.6) });
  }
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  paint(g, 4, Math.min(...xs) - 3, Math.min(...ys) - 3, Math.max(...xs) + 3, Math.max(...ys) + 3, (px, py) => {
    let best = 9, bt = 0;
    for (let i = 0; i <= n; i++) {
      const d = Math.hypot(px - pts[i].x, py - pts[i].y);
      if (d < best) { best = d; bt = i / n; }
    }
    return best <= 1.95 ? shade(tailCoat(c, bt), false) : 0;
  }, true);
}

function drawHead(g: CatGrid, r: Rig, c: CoatId) {
  const hx = Math.round(r.head.x - 0.5) + 0.5, hy = Math.round(r.head.y - 0.5) + 0.5;
  const co = Math.cos(r.headA), si = Math.sin(r.headA);
  const local = (x: number, y: number): [number, number] => {
    const dx = x - hx, dy = y - hy;
    return [co * dx + si * dy, -si * dx + co * dy];
  };
  const flat = r.ear;
  // 耳朵：三角形；flat 越大越往外壓平
  const earShape = (x: number, y: number): number => {
    const ax = Math.abs(x);
    const tipX = 7 + flat * 4.6, tipY = -10.8 + flat * 5.8;
    const e1 = [1.7 + flat * 1.8, -5.8], e2 = [8.6, -1.4];
    const cr = (p: number[], q: number[]) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (ax - p[0]);
    const tip = [tipX, tipY];
    const s1 = cr(e1, tip), s2 = cr(tip, e2), s3 = cr(e2, e1);
    if (!(s1 >= -0.4 && s2 >= -0.4 && s3 >= -0.4)) return 0;
    const inner = s1 > 6.5 && s2 > 6.5 && y > tipY + 2.4;
    return inner ? M.pink : headCoat(c, x, Math.min(y, -4));
  };
  const gx = Math.round(r.gazeX * 2), gy = Math.round(r.gazeY * 1.4);
  paint(g, 1, hx - 14, hy - 14, hx + 14, hy + 14, (x, y) => {
    const [lx, ly] = local(x, y);
    // 臉：上圓下寬的包子臉
    const rx = 8.6 + (ly > 0 ? 0.35 : 0), ry = ly > 0 ? 6.7 : 7.1;
    const inFace = Math.abs(lx / rx) ** 2.5 + Math.abs(ly / ry) ** 2.4 <= 1;
    if (!inFace) return earShape(lx, ly);
    const fx = lx - gx, fy = ly - gy;
    // 眼睛：上半是大瞳孔，下緣透出虹膜顏色
    const ex = Math.abs(fx) - 4, ey = fy - 0.5;
    if (r.eye > 0.3) {
      const h = 0.5 + r.eye * 1.6;
      if (Math.abs(ex) <= 1.55 && Math.abs(ey) <= h) {
        const sx = fx > 0 ? ex : -ex; // 眼睛內以畫面方向為準
        const row = Math.floor(ey + 2); // 0..3，由上到下
        if (r.eye > 0.7 && row === 1 && sx < -0.5) return M.glint;
        if (row <= 1 || (r.pupil > 0.6 && row === 2)) return M.pupil; // 最下排一律留虹膜，黑貓才看得到眼睛
        if (row === 2) return Math.abs(sx - r.gazeX * 0.8) < 0.7 ? M.pupil : M.iris;
        return M.iris;
      }
    } else if (Math.abs(ex) <= 2.1) {
      // 瞇起來的笑眼
      const arc = Math.abs(ex) < 0.7 ? -0.6 : Math.abs(ex) < 1.6 ? -0.6 : 0.4;
      if (Math.abs(ey - arc) <= 0.5) return M.outline;
    }
    // 鼻子與嘴
    if (Math.abs(fx) <= 1.1 && fy >= 2 && fy < 3) return M.pink;
    if (r.mouth > 0.12) {
      const mh = 0.8 + r.mouth * 2.6, mw = 1.3 + r.mouth * 1.6, my = fy - 3.4 - mh * 0.5;
      const d = (fx / mw) ** 2 + (my / (mh * 0.62)) ** 2;
      if (d <= 0.6) return M.mouth;
      if (d <= 1.3) return M.outline;
    } else {
      const ax = Math.abs(fx);
      if ((ax < 0.6 && fy >= 3 && fy < 4) || (ax >= 0.6 && ax < 1.6 && fy >= 4 && fy < 5) || (ax >= 1.6 && ax < 2.6 && fy >= 3 && fy < 4)) return M.lip;
    }
    return shade(headCoat(c, lx, ly), ly > 5 && Math.abs(lx) > 3.4);
  }, true);
  // 鬍鬚
  for (const s of [-1, 1]) for (const [wx, wy] of [[9.6, 2.4], [10.6, 2.4], [9.4, 4.6], [10.4, 4.6]]) {
    const x = s * wx + gx * 0.4, y = wy;
    const px = Math.floor(hx + co * x - si * y + ORIGIN_X), py = Math.floor(hy + si * x + co * y + ORIGIN_Y);
    const k = py * GRID_W + px;
    if (px > 0 && px < GRID_W && py > 0 && py < ORIGIN_Y && !g.mat[k]) { g.mat[k] = 255; }
  }
}

// ── 配件（以頭部座標貼上，跟著頭轉） ─────────────────────
export type AccessoryId = "none" | "bell" | "bow" | "scarf" | "glasses" | "crown";

/** 材質 32 起為配件色 */
export const ACC_COLORS = {
  y: "#FACC15", h: "#FEF08A", d: "#CA8A04", r: "#E11D48", R: "#9F1239", p: "#FB7185",
  c: "#38BDF8", f: "#111827", l: "#1E293B", g: "#93C5FD", w: "#FEF2F2", k: "#FCA5A5",
} as const;
export const ACC_KEYS = Object.keys(ACC_COLORS) as Array<keyof typeof ACC_COLORS>;

const ACC_ART: Record<Exclude<AccessoryId, "none">, { x: number; y: number; gaze?: boolean; art: string[] }> = {
  crown: { x: -4, y: -12, art: ["h...h...h", "yy.yyy.yy", "yyyyyyyyy", "ycyyryycy", "ddddddddd"] },
  glasses: { x: -7, y: -2, gaze: true, art: ["fffffffffffffff", ".fgglf...fgglf.", ".fgllf...fgllf.", ".flllf...flllf.", "..fff.....fff.."] },
  bell: { x: -5, y: 7, art: ["rrrrrrrrrrr", ".RRRhyyRRR.", "....yyd....", "....ddd...."] },
  bow: { x: -4, y: 7, art: ["rr.....rr", "rprrRrrpr", "rprrRrrpr", "rr.....rr"] },
  scarf: { x: -6, y: 6, art: ["rrwwrrwwrrwwr", "rrwwrrwwrrwwr", ".RkkRRkkRRkk.", "........rrr..", "........www..", "........rrr..", "........w.w.."] },
};

function drawAccessory(g: CatGrid, r: Rig, acc: AccessoryId) {
  if (acc === "none") return;
  const { x: ox, y: oy, art, gaze } = ACC_ART[acc];
  const hx = Math.round(r.head.x - 0.5) + 0.5, hy = Math.round(r.head.y - 0.5) + 0.5;
  const co = Math.cos(r.headA), si = Math.sin(r.headA);
  const gx = gaze ? Math.round(r.gazeX * 2) : 0, gy = gaze ? Math.round(r.gazeY * 1.4) : 0;
  const earDrop = acc === "crown" ? 1 : 0;
  for (let j = Math.max(1, Math.floor(hy + ORIGIN_Y - 16)); j < Math.min(ORIGIN_Y, hy + ORIGIN_Y + 16); j++) {
    for (let i = Math.max(1, Math.floor(hx + ORIGIN_X - 16)); i < Math.min(GRID_W - 1, hx + ORIGIN_X + 16); i++) {
      const dx = i + 0.5 - ORIGIN_X - hx, dy = j + 0.5 - ORIGIN_Y - hy;
      const c = art[Math.round(-si * dx + co * dy - gy - earDrop) - oy]?.[Math.round(co * dx + si * dy - gx) - ox];
      if (c && c !== ".") g.mat[j * GRID_W + i] = 32 + ACC_KEYS.indexOf(c as keyof typeof ACC_COLORS);
    }
  }
}

/** 外輪廓：所有與透明相鄰的外圍補一圈 */
function outline(g: CatGrid) {
  const src = g.mat.slice();
  const solid = (k: number) => src[k] !== 0 && src[k] !== 255;
  for (let y = 0; y < GRID_H; y++) for (let x = 0; x < GRID_W; x++) {
    const k = y * GRID_W + x;
    if (solid(k)) continue;
    if ((x > 0 && solid(k - 1)) || (x < GRID_W - 1 && solid(k + 1)) || (y > 0 && solid(k - GRID_W)) || (y < GRID_H - 1 && solid(k + GRID_W))) g.mat[k] = M.outline;
    else if (src[k] === 255) g.mat[k] = M.line;
  }
}

/** 依朝向把面左的關節換到畫面座標 */
function oriented(r: Rig): Rig {
  const f = r.face, m = (p: Pt): Pt => ({ x: p.x * f, y: p.y - r.lift });
  return {
    ...r, chest: m(r.chest), hip: m(r.hip), head: m(r.head), tail: m(r.tail),
    footNF: m(r.footNF), footFF: m(r.footFF), footNH: m(r.footNH), footFH: m(r.footFH),
    headA: r.headA * (f >= 0 ? 1 : -1),
  };
}

export function rasterCat(rig: Rig, coat: CoatId, t: number, tailAmp = 1, acc: AccessoryId = "none"): { grid: CatGrid; rig: Rig } {
  const g: CatGrid = { mat: new Uint8Array(GRID_W * GRID_H), part: new Uint8Array(GRID_W * GRID_H) };
  const r = oriented(rig);
  const f = r.face >= 0 ? 1 : -1;
  const up = r.roll < 0;
  const root = (p: Pt, rad: number, dx: number): Pt => ({ x: p.x + dx * r.face, y: p.y + (up ? -rad * 0.35 : rad * 0.3) });
  const sF = root(r.chest, r.chestR, -0.5), sH = root(r.hip, r.hipR, 1);
  if (r.tailFront <= 0.5) drawTail(g, r, coat, t, tailAmp);
  drawLimb(g, coat, { x: sF.x + 1.5 * f, y: sF.y }, r.footFF, 0.6 * f, true, false, 2.3, 1.9, -0.7 * f);
  drawLimb(g, coat, { x: sH.x + 1.2 * f, y: sH.y }, r.footFH, 2 * f * (1 - r.haunch), false, false, 2.8, 1.9, -0.8 * f);
  drawTorso(g, r, coat);
  drawLimb(g, coat, sH, r.footNH, 2.2 * f * (1 - r.haunch), false, true, 3.1 + r.haunch * 1.4, 1.9 + r.haunch * 0.4, (-0.8 - r.haunch * 1.4) * f);
  // 舉到臉旁的前掌（洗臉、討吃）要蓋在頭前面
  const raised = !up && r.footNF.y + r.lift < -9;
  const nearArm = () => drawLimb(g, coat, sF, r.footNF, 0.4 * f, true, true, 2.4, 1.9, -0.7 * f);
  if (!raised) nearArm();
  if (r.tailFront > 0.5) drawTail(g, r, coat, t, tailAmp * 0.25);
  drawHead(g, r, coat);
  drawAccessory(g, r, acc);
  if (raised) nearArm();
  outline(g);
  return { grid: g, rig: r };
}

// ── 姿勢 ─────────────────────────────────────────────────

const P = (x: number, y: number): Pt => ({ x, y });

export const SIT: Rig = {
  face: 1, lift: 0,
  chest: P(-3, -12.5), chestR: 6.2, hip: P(3.2, -7.8), hipR: 7.6, roll: 1,
  head: P(-3.5, -23), headA: 0, ear: 0, gazeX: 0, gazeY: 0, eye: 1, pupil: 0.15, mouth: 0,
  footNF: P(-5.5, 0), footFF: P(-0.8, -0.4), footNH: P(3, 0), footFH: P(6, -0.6), haunch: 1,
  tail: P(9, -3), tailA: -0.05, tailCurl: -1.9, tailLen: 17, tailFront: 0,
};
const pose = (p: Partial<Rig>): Rig => ({ ...SIT, ...p });

export const STAND = pose({
  chest: P(-7, -12.5), chestR: 5.7, hip: P(8.5, -12.5), hipR: 5.9,
  head: P(-12.5, -19.5), haunch: 0,
  footNF: P(-8, 0), footFF: P(-4.5, -0.6), footNH: P(9.5, 0), footFH: P(12, -0.6),
  tail: P(13.5, -15.5), tailA: -0.75, tailCurl: -1.1, tailLen: 16,
});
export const EAT = pose({ ...STAND, chest: P(-6, -9.8), head: P(-14, -10), headA: -0.12, eye: 0, gazeY: 1, footNF: P(-7, 0), footFF: P(-3, -0.6) });
export const BOW = pose({ ...STAND, chest: P(-7, -6.4), hip: P(8.5, -13.5), head: P(-13, -11.5), headA: -0.08, eye: 0, footNF: P(-17, 0), footFF: P(-14, -0.8), tail: P(12.5, -17.5), tailA: -1.25, tailCurl: -1.3 });
export const CROUCH = pose({ ...STAND, chest: P(-7, -6.8), hip: P(8.5, -8.6), hipR: 6.4, head: P(-13, -12.5), haunch: 0.6, pupil: 1, gazeY: 0.3, footNF: P(-13.5, 0), footFF: P(-10, -0.6), footNH: P(8, 0), footFH: P(12, -0.6), tail: P(14, -9), tailA: -0.35, tailCurl: -1.2 });
export const LEAP = pose({ ...STAND, chest: P(-8, -13.5), hip: P(8.5, -11), head: P(-14, -20), headA: -0.1, pupil: 1, footNF: P(-19.5, -13), footFF: P(-17, -9), footNH: P(18.5, -4.5), footFH: P(16, -2), tail: P(13.5, -13), tailA: -0.5, tailCurl: 0.5, mouth: 0.35 });
export const CAUGHT = pose({ ...BOW, hip: P(8.5, -9.5), hipR: 6.2, haunch: 0.5, footNH: P(9, 0), tail: P(13.5, -11), footNF: P(-17.5, -1.2) });
export const SLEEP = pose({
  chest: P(-3.5, -6.6), chestR: 6.6, hip: P(6, -7), hipR: 7.4, head: P(-9, -7.6), headA: -0.16, ear: 0.15, eye: 0, haunch: 1,
  footNF: P(-7.5, 0), footFF: P(-2, -0.4), footNH: P(5, 0), footFH: P(8, -0.4),
  tail: P(11.5, -4.5), tailA: 2.2, tailCurl: 1.1, tailLen: 17, tailFront: 1,
});
export const BELLY = pose({
  chest: P(-5, -6.6), chestR: 6.3, hip: P(8, -6.6), hipR: 6.8, roll: -1, head: P(-14, -9), headA: -1.1, ear: 0.1, eye: 0, haunch: 0,
  footNF: P(-7.5, -16), footFF: P(-2.5, -15), footNH: P(13, -16), footFH: P(7.5, -15),
  tail: P(14, -3), tailA: 0.1, tailCurl: -0.3, tailLen: 14,
});

/** 材質編號 → 顏色；繪圖時查表 */
export function catColorTable(coat: CoatId): string[] {
  const c = COAT_COLORS[coat];
  const table = [
    "", c.outline, c.base, c.baseS, c.light, c.lightS, c.a, c.aS, c.b, c.bS,
    c.pink, c.iris, c.pupil, "#FFFFFF", c.line, "#E8808C", c.lip,
  ];
  ACC_KEYS.forEach((k, i) => { table[32 + i] = ACC_COLORS[k]; });
  return table;
}
