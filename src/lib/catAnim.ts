/**
 * 把行為 (catSim) 轉成姿勢：決定目標位置，再用固定時間常數平滑逼近。
 * 換底圖時先壓低（或撐起）到兩個姿勢高度相接的那一刻才換，頭從原位滑過去，所以不會跳圖。
 */
import {
  BELLY, BOW, CEL_INFO, CROUCH, EAT, GRID_W, LEAP, ORIGIN_X, ORIGIN_Y, SCALE, SIT, SLEEP, STAND,
  createGrid, rasterCat, type AccessoryId, type BodyCel, type CatGrid, type CoatId, type Pt, type Rig,
} from "./catRig.ts";
import { CEL_H, CEL_W } from "./catCels.ts";
import { HALF_W, type CatSim, type PetZone } from "./catSim.ts";

export interface CatAnim {
  rig: Rig;
  tailAmp: number;
  /** 走路步態的混合程度，起步與停下時漸進 */
  gait: number;
  /** 影子寬度與中心，跟著姿勢平滑變化 */
  shadow: { w: number; dx: number };
  /** 畫面緩衝區，每一格重複使用 */
  grid: CatGrid;
}

/** 貓腳底在房間裡的 y */
export const GROUND_Y = 93;

const SHADOW: Record<BodyCel, { w: number; dx: number }> = {
  sit: { w: 26, dx: 1 }, walk: { w: 34, dx: 1 }, eat: { w: 36, dx: 1 }, bow: { w: 38, dx: -1 }, crouch: { w: 36, dx: 0 }, leap: { w: 38, dx: -1 },
  sleep: { w: 38, dx: 0 }, peek: { w: 38, dx: 0 }, groom: { w: 30, dx: 3 }, belly1: { w: 42, dx: -1 }, belly2: { w: 42, dx: -1 },
};

export function createCatAnim(s: CatSim): CatAnim {
  return { rig: { ...SIT, face: s.facingLeft ? 1 : -1 }, tailAmp: 1, gait: 0, shadow: { ...SHADOW.sit }, grid: createGrid() };
}

const at = (p: Pt, dx: number, dy: number): Pt => ({ x: p.x + dx, y: p.y + dy });
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** 腳步：著地時相對身體等速後退（腳不打滑），離地時往前擺 */
function step(phase: number, reach: number): Pt {
  const p = phase - Math.floor(phase);
  if (p < 0.62) return { x: reach * (p / 0.62 - 0.5), y: 0 };
  const q = (p - 0.62) / 0.38;
  return { x: reach * (0.5 - q * q * (3 - 2 * q)), y: -Math.sin(Math.PI * q) * 4.6 };
}

export function catTarget(s: CatSim, teasing: boolean): { rig: Rig; tail: number; walking: boolean } {
  const e = s.t - s.since;
  const wave = (ms: number) => Math.sin((s.t / ms) * Math.PI * 2);
  const breath = wave(3_200);
  const y = (v: number): Pt => ({ x: 0, y: v });
  let r: Rig;
  let tail = 1;
  let walking = false;

  switch (s.mode) {
    case "walk":
    case "go_eat": {
      walking = true;
      const run = s.speed > 0.06 && s.mode === "walk";
      const cycle = run ? 17 : 13; // 一個步態循環走幾個房間像素
      const reach = cycle * SCALE * 0.62, ph = s.walkDist / cycle;
      const bob = Math.sin(ph * Math.PI * 4) * 0.9;
      const foot = (base: Pt, offset: number) => { const f = step(ph + offset, reach); return at(base, f.x, f.y); };
      r = {
        ...STAND, front: y(bob), rear: y(-bob),
        footNH: foot(STAND.footNH, 0), footNF: foot(STAND.footNF, 0.25), footFH: foot(STAND.footFH, 0.5), footFF: foot(STAND.footFF, 0.75),
      };
      if (s.rubbing) { r.tailA = -1.4; r.tailCurl = -0.5; tail = 1.6; } // 蹭過去時尾巴豎直
      break;
    }
    case "eat":
      r = { ...EAT, front: y(wave(420) * 1.6) };
      break;
    case "stretch":
      r = { ...BOW, rear: y(-Math.sin(Math.min(1, e / 1_200) * Math.PI) * 3) };
      break;
    case "pet_back":
      r = { ...BOW, rear: y(wave(700) * 1.6), tailA: -1.5, tailCurl: -0.8 };
      tail = 1.6;
      break;
    case "crouch":
      r = { ...CROUCH, rear: { x: wave(210) * 2.2, y: 0 } };
      tail = 3;
      break;
    case "pounce":
      r = LEAP;
      break;
    case "caught":
      r = { ...BOW, front: { x: wave(260) * 1.6, y: 0 } };
      tail = 2.5;
      break;
    case "sleep":
    case "peek":
      r = { ...SLEEP, stretch: 1 + breath * 0.035, body: s.mode === "peek" || handNear(s) ? "peek" : "sleep" };
      break;
    case "pet_belly":
      r = { ...BELLY, stretch: 1 + wave(1_600) * 0.03 };
      break;
    case "swat":
      r = { ...BELLY, body: Math.floor(e / 170) % 2 === 0 ? "belly2" : "belly1" };
      break;
    case "groom":
      r = { ...SIT, headCel: null, body: "groom", front: { x: 0, y: Math.max(-0.4, wave(620)) * 2 } }; // 一下一下舔手
      break;
    default: {
      // 坐姿家族：身體不動，頭獨立動作
      r = { ...SIT, stretch: 1 + breath * 0.028 };
      const f = s.facingLeft ? 1 : -1;
      const hx = s.catX + HALF_W + HEAD_X * f;
      const look = teasing ? { x: s.wandX, y: s.wandY } : s.cursor && s.t - s.cursor.at < 4_000 ? s.cursor : null;
      if (s.mode === "idle") {
        if (look) {
          r.gazeX = clamp((look.x - hx) / 26, -1, 1);
          r.gazeY = clamp((look.y - (GROUND_Y - 26)) / 30, -1, 0.8);
          r.head = { x: r.gazeX * 2.4 * f, y: r.gazeY < -0.5 ? -1 : 0 };
          if (teasing) { r.pupil = 1; tail = 2; }
        }
        if (s.t % 2_830 >= 2_690) r.eye = 0;
      } else if (s.mode === "happy") {
        r.headCel = "headHappy"; r.head = y(wave(620) * 1.2); tail = 2;
      } else if (s.mode === "look_up") {
        r.gazeY = -1; r.head = y(-1);
      } else if (s.mode === "tilt") {
        r.headA = -0.34; r.pupil = 1;
      } else if (s.mode === "yawn") {
        const k = Math.sin(clamp((e - 100) / 1_250, 0, 1) * Math.PI);
        r.headCel = k > 0.45 ? "headYawn" : "headHappy";
        r.head = y(-2 * k);
      } else if (s.mode === "beg") {
        const call = e % 1_500 > 850 && e % 1_500 < 1_350;
        r.headCel = call ? "headMeow" : "headOpen";
        r.gazeY = -0.7; r.pupil = 1; r.head = y(call ? -1 : 0);
      } else if (s.mode === "pet_head" || s.mode === "pet_chin") {
        // 頭會順著你的手蹭過去
        const push = s.stroke && s.cursor ? clamp((s.cursor.x - hx) / 5, -1, 1) : wave(900) * 0.6;
        const top = s.mode === "pet_head";
        r.headCel = top ? "headFlat" : "headChin"; tail = 1.6;
        r.head = { x: push * 3 * f, y: 0 };
        r.headA = push * (top ? 0.1 : -0.08) * f;
      }
    }
  }
  return { rig: { ...r, face: s.facingLeft ? 1 : -1, lift: s.lift }, tail, walking };
}

function handNear(s: CatSim): boolean {
  const c = s.cursor;
  return !!c && s.t - c.at < 1_500 && Math.abs(c.x - s.catX - HALF_W) < 22 && c.y > GROUND_Y - 24;
}

const SIT_HEAD = CEL_INFO.headOpen.eyes!;
/** 頭中心距離身體中央（房間像素） */
const HEAD_X = (SIT_HEAD.x - CEL_W / 2) / SCALE;
const headOf = (b: BodyCel) => CEL_INFO[b].eyes ?? SIT_HEAD;
const tall = (b: BodyCel) => CEL_H - headOf(b).y;
/** 同一姿勢的細部變化（偷瞄、揮拳、洗臉）直接換圖 */
const family = (b: BodyCel) => (b === "peek" ? "sleep" : b.replace(/\d$/, ""));

/** 頭目前在畫面上的位置（貓像素、面向左、相對腳底中央），供測試與換圖銜接 */
export function headAt(r: Rig): Pt {
  const h = headOf(r.body), move = r.body === "sit" ? r.head : r.front;
  return { x: h.x - CEL_W / 2 + move.x, y: -tall(r.body) * r.stretch + move.y - r.lift * SCALE };
}

const ease = (dt: number, tau: number) => 1 - Math.exp(-dt / tau);
const RATE: Partial<Record<keyof Rig, number>> = { eye: 32, gazeX: 70, gazeY: 70, face: 55, head: 62, headA: 80 };

export function updateAnim(a: CatAnim, s: CatSim, dt: number, teasing: boolean) {
  const { rig: to, tail, walking } = catTarget(s, teasing);
  a.gait += ((walking ? 1 : 0) - a.gait) * ease(dt, 70);
  a.tailAmp += (tail - a.tailAmp) * ease(dt, 160);
  const fast = s.mode === "pounce" || s.mode === "swat";
  const quick = fast ? 38 : s.mode === "crouch" || s.mode === "caught" ? 55 : 95;

  const cur: Rig = { ...a.rig };
  let squash = false;
  if (family(cur.body) === family(to.body)) cur.body = to.body;
  else {
    // 目標比較矮就先蹲低，直到高度接得上
    const meet = Math.max(0.62, (tall(to.body) * 1.15) / tall(cur.body));
    if (meet < 1 && cur.stretch > meet + 0.02 && !fast) {
      squash = true;
      cur.stretch += (meet - 0.06 - cur.stretch) * ease(dt, 45);
    } else {
      const was = headAt(cur);
      cur.body = to.body;
      cur.stretch = clamp(-(was.y + cur.lift * SCALE) / tall(to.body), 0.65, to.body === "eat" ? 1.12 : 1.3);
      cur.front = cur.rear = cur.head = { x: 0, y: 0 };
      const now = headAt(cur);
      const d = { x: clamp(was.x - now.x, -26, 26), y: clamp(was.y - now.y, -16, 16) };
      if (to.body === "sit") {
        cur.head = d;
        cur.front = cur.rear = { x: d.x * 0.5, y: 0 }; // 身體跟著側傾，頭不會離開脖子
      } else cur.front = d;
      cur.footNF = to.footNF; cur.footFF = to.footFF; cur.footNH = to.footNH; cur.footFH = to.footFH;
    }
  }
  cur.headCel = cur.body === "sit" ? to.headCel ?? cur.headCel ?? "headOpen" : null;

  const next = { ...cur } as Record<string, unknown>;
  for (const key of Object.keys(to) as Array<keyof Rig>) {
    const from = cur[key], target = to[key];
    if (key === "body" || key === "headCel" || (key === "stretch" && squash)) continue;
    if (key === "lift") { next[key] = target; continue; }
    const tau = key.startsWith("foot") ? (walking ? 14 + 60 * (1 - a.gait) : quick) : Math.min(RATE[key] ?? quick, Math.max(quick, 32));
    const k = ease(dt, tau);
    if (typeof target === "number") next[key] = (from as number) + (target - (from as number)) * k;
    else {
      const p = from as Pt, q = target as Pt;
      next[key] = { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k };
    }
  }
  a.rig = next as unknown as Rig;
  const sh = SHADOW[a.rig.body];
  a.shadow = { w: a.shadow.w + (sh.w - a.shadow.w) * ease(dt, 80), dx: a.shadow.dx + (sh.dx * a.rig.face - a.shadow.dx) * ease(dt, 80) };
}

export function renderAnim(a: CatAnim, s: CatSim, coat: CoatId, acc: AccessoryId): CatGrid {
  return rasterCat(a.rig, coat, s.t, a.tailAmp, acc, a.grid);
}

const ZONES: ReadonlyArray<PetZone | null> = [null, "head", "chin", "back", "belly"];

/** 房間座標 (x, y) 摸到貓的哪裡；直接查畫面上那個像素屬於哪個部位，沒碰到回傳 null。 */
export function hitZone(a: CatAnim, s: CatSim, x: number, y: number): PetZone | null {
  const gx = Math.floor((x - s.catX - HALF_W) * SCALE + ORIGIN_X), gy = Math.floor((y - GROUND_Y) * SCALE + ORIGIN_Y);
  // 容許 4 貓像素誤差，由近到遠
  for (let d = 0; d <= 4; d++) for (let j = -d; j <= d; j++) for (let i = -d; i <= d; i++) {
    if (gx + i < 0 || gx + i >= GRID_W) continue;
    const zone = ZONES[a.grid.part[(gy + j) * GRID_W + gx + i] ?? 0];
    if (zone) return zone;
  }
  return null;
}
