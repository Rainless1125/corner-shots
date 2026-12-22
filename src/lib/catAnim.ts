/**
 * 把行為 (catSim) 轉成骨架姿勢：決定目標關節位置，再用固定時間常數平滑逼近。
 * 所有過渡都由插值產生，因此任何兩個動作之間都是連續的。
 */
import {
  BELLY, BOW, CAUGHT, CROUCH, EAT, GRID_W, LEAP, ORIGIN_X, ORIGIN_Y, SIT, SLEEP, STAND,
  rasterCat, type AccessoryId, type CatGrid, type CoatId, type Pt, type Rig,
} from "./catRig.ts";
import { HALF_W, type CatSim, type PetZone } from "./catSim.ts";

export interface CatAnim {
  rig: Rig;
  tailAmp: number;
  /** 走路步態的混合程度，起步與停下時漸進 */
  gait: number;
  frame: { grid: CatGrid; rig: Rig } | null;
}

/** 貓腳底在房間裡的 y */
export const GROUND_Y = 93;

export function createCatAnim(s: CatSim): CatAnim {
  return { rig: { ...SIT, face: s.facingLeft ? 1 : -1 }, tailAmp: 1, gait: 0, frame: null };
}

const at = (p: Pt, dx: number, dy: number): Pt => ({ x: p.x + dx, y: p.y + dy });
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** 腳步：著地時相對身體等速後退（腳不打滑），離地時往前擺 */
function step(phase: number, reach: number): Pt {
  const p = phase - Math.floor(phase);
  if (p < 0.62) return { x: reach * (p / 0.62 - 0.5), y: 0 };
  const q = (p - 0.62) / 0.38;
  return { x: reach * (0.5 - q * q * (3 - 2 * q)), y: -Math.sin(Math.PI * q) * 3 };
}

export function catTarget(s: CatSim, teasing: boolean): { rig: Rig; tail: number; walking: boolean } {
  const e = s.t - s.since;
  const wave = (ms: number) => Math.sin((s.t / ms) * Math.PI * 2);
  const breath = wave(3_200);
  let r: Rig;
  let tail = 1;
  let walking = false;

  switch (s.mode) {
    case "walk":
    case "go_eat": {
      walking = true;
      const run = s.speed > 0.06 && s.mode === "walk";
      const cycle = run ? 21 : 15;
      const reach = cycle * 0.62, ph = s.walkDist / cycle;
      const bob = Math.sin(ph * Math.PI * 4) * 0.45;
      const foot = (base: Pt, offset: number) => { const f = step(ph + offset, reach); return at(base, f.x, f.y); };
      r = {
        ...STAND,
        chest: at(STAND.chest, 0, bob), hip: at(STAND.hip, 0, -bob), head: at(STAND.head, run ? -1 : 0, bob * 0.8 + (run ? 1.5 : 0)),
        footNH: foot(STAND.footNH, 0), footNF: foot(STAND.footNF, 0.25), footFH: foot(STAND.footFH, 0.5), footFF: foot(STAND.footFF, 0.75),
        pupil: teasing ? 1 : 0.15,
      };
      if (s.rubbing) r = { ...r, eye: 0, headA: 0.2 + wave(900) * 0.08, tailA: -1.35, tailCurl: -0.4, tailLen: 17 };
      break;
    }
    case "eat":
      r = { ...EAT, head: at(EAT.head, 0, wave(420) * 0.9) };
      break;
    case "stretch":
      r = { ...BOW, hip: at(BOW.hip, 0, -Math.sin(Math.min(1, e / 1_200) * Math.PI) * 1.5) };
      break;
    case "pet_back":
      r = { ...BOW, hip: at(BOW.hip, 0, wave(700) * 0.8), tailA: -1.45, tailCurl: -0.6 };
      tail = 1.6;
      break;
    case "crouch":
      r = { ...CROUCH, hip: at(CROUCH.hip, wave(210) * 1.3, 0), tail: at(CROUCH.tail, wave(210) * 1.3, 0) };
      tail = 3;
      break;
    case "pounce":
      r = LEAP;
      break;
    case "caught":
      r = { ...CAUGHT, footNF: at(CAUGHT.footNF, wave(260) * 1.2, 0) };
      tail = 2.5;
      break;
    case "sleep":
    case "peek":
      r = { ...SLEEP, chestR: SLEEP.chestR + breath * 0.25, hipR: SLEEP.hipR + breath * 0.4, chest: at(SLEEP.chest, 0, -breath * 0.2), hip: at(SLEEP.hip, 0, -breath * 0.3) };
      if (s.mode === "peek" || handNear(s)) r = { ...r, eye: 0.55, ear: 0 };
      break;
    case "pet_belly":
      r = { ...BELLY, footNF: at(BELLY.footNF, wave(800) * 0.9, wave(800) * 1), footFF: at(BELLY.footFF, 0, -wave(800)), footNH: at(BELLY.footNH, wave(1_300) * 0.8, 0) };
      break;
    case "swat": {
      const k = Math.max(0, Math.sin((e / 270) * Math.PI));
      r = { ...BELLY, eye: 1, pupil: 1, footNF: { x: -9 - k * 6, y: -17 - k * 5 }, mouth: 0.35 };
      tail = 3;
      break;
    }
    default: {
      // 坐姿家族
      r = { ...SIT, chest: at(SIT.chest, 0, -breath * 0.25), hipR: SIT.hipR + breath * 0.15 };
      const look = teasing ? { x: s.wandX, y: s.wandY } : s.cursor && s.t - s.cursor.at < 4_000 ? s.cursor : null;
      if (s.mode === "idle" && look) {
        const f = s.facingLeft ? 1 : -1;
        const hx = s.catX + HALF_W + SIT.head.x * f, hy = GROUND_Y + SIT.head.y;
        r.gazeX = clamp((look.x - hx) / 26, -1, 1);
        r.gazeY = clamp((look.y - hy) / 30, -1, 0.8);
        r.head = at(SIT.head, r.gazeX * 1.2 * f, r.gazeY < -0.5 ? -1 : 0);
        if (teasing) { r.pupil = 1; tail = 2; }
      }
      if (s.mode === "idle") {
        if (s.t % 2_830 >= 2_690) r.eye = 0;
        if (s.t % 7_100 > 6_950) r.ear = 0.5; // 偶爾抖耳朵
      } else if (s.mode === "happy") {
        r.eye = 0; r.head = at(SIT.head, 0, wave(620) * 0.7); tail = 2;
      } else if (s.mode === "look_up") {
        r.gazeY = -1; r.head = at(SIT.head, 0, -1);
      } else if (s.mode === "tilt") {
        r.headA = 0.3; r.head = at(SIT.head, 0.6, 0.4); r.pupil = 0.8;
      } else if (s.mode === "yawn") {
        const k = Math.sin(clamp((e - 150) / 1_150, 0, 1) * Math.PI);
        r.mouth = k; r.eye = k > 0.15 ? 0 : 0.5; r.head = at(SIT.head, 0.8 * k, -1.2 * k); r.headA = 0.12 * k; r.ear = 0.35 * k;
      } else if (s.mode === "beg") {
        const call = e % 1_500 > 850 && e % 1_500 < 1_350;
        r.gazeY = -0.7; r.pupil = 1; r.mouth = call ? 0.55 : 0;
        r.head = at(SIT.head, 0, call ? -1 : 0);
        r.footNF = { x: -10, y: -10.5 + wave(700) * 1.6 }; // 舉起前掌討吃
      } else if (s.mode === "groom") {
        const k = wave(520);
        r.eye = 0; r.headA = -0.2 + k * 0.06; r.head = at(SIT.head, -1, 1.6 + k * 0.6);
        r.footNF = { x: -9.5, y: -15 + k * 1.8 };
      } else if (s.mode === "pet_head" || s.mode === "pet_chin") {
        const f = s.facingLeft ? 1 : -1;
        const hx = s.catX + HALF_W + SIT.head.x * f;
        // 頭會順著你的手蹭過去
        const push = s.stroke && s.cursor ? clamp((s.cursor.x - hx) / 5, -1, 1) : wave(900) * 0.6;
        r.eye = 0; tail = 1.6;
        if (s.mode === "pet_head") { r.ear = 0.85; r.head = at(SIT.head, push * 1.8 * f, 1.6); r.headA = push * 0.14 * f; }
        else { r.gazeY = -1.4; r.head = at(SIT.head, push * 1.2 * f, -1.2); r.headA = (0.06 - push * 0.12) * f; }
      }
    }
  }
  return { rig: { ...r, face: s.facingLeft ? 1 : -1, lift: s.lift }, tail, walking };
}

function handNear(s: CatSim): boolean {
  const c = s.cursor;
  return !!c && s.t - c.at < 1_500 && Math.abs(c.x - s.catX - HALF_W) < 24 && c.y > GROUND_Y - 24;
}

const RATE: Partial<Record<keyof Rig, number>> = { eye: 32, mouth: 60, gazeX: 70, gazeY: 70, face: 55, head: 62, headA: 80, ear: 55 };

export function updateAnim(a: CatAnim, s: CatSim, dt: number, teasing: boolean) {
  const { rig: to, tail, walking } = catTarget(s, teasing);
  a.gait += ((walking ? 1 : 0) - a.gait) * (1 - Math.exp(-dt / 70));
  a.tailAmp += (tail - a.tailAmp) * (1 - Math.exp(-dt / 160));
  const quick = s.mode === "pounce" || s.mode === "swat" ? 38 : s.mode === "crouch" || s.mode === "caught" ? 55 : 95;
  const next = { ...to } as Record<string, unknown>;
  for (const key of Object.keys(to) as Array<keyof Rig>) {
    const tau = key.startsWith("foot") ? (walking ? 14 + 60 * (1 - a.gait) : quick) : Math.min(RATE[key] ?? quick, Math.max(quick, 32));
    const k = 1 - Math.exp(-dt / tau);
    const from = a.rig[key], target = to[key];
    if (key === "lift") next[key] = target;
    else if (typeof target === "number") next[key] = (from as number) + (target - (from as number)) * k;
    else next[key] = { x: (from as Pt).x + (target.x - (from as Pt).x) * k, y: (from as Pt).y + (target.y - (from as Pt).y) * k };
  }
  a.rig = next as unknown as Rig;
}

export function renderAnim(a: CatAnim, s: CatSim, coat: CoatId, acc: AccessoryId) {
  a.frame = rasterCat(a.rig, coat, s.t, a.tailAmp, acc);
  return a.frame;
}

/** 房間座標 (x, y) 摸到貓的哪裡；直接查畫面上那個像素屬於哪個部位，沒碰到回傳 null。 */
export function hitZone(a: CatAnim, s: CatSim, x: number, y: number): PetZone | null {
  if (!a.frame) return null;
  const gx = Math.floor(x - (s.catX + HALF_W) + ORIGIN_X), gy = Math.floor(y - GROUND_Y + ORIGIN_Y);
  const { grid, rig } = a.frame;
  let part = 0;
  // 容許 2 像素誤差，由近到遠
  for (let d = 0; d <= 2 && !part; d++) for (let j = -d; j <= d && !part; j++) for (let i = -d; i <= d && !part; i++) {
    part = grid.part[(gy + j) * GRID_W + gx + i] ?? 0;
    if (gx + i < 0 || gx + i >= GRID_W) part = 0;
  }
  if (!part) return null;
  const lx = x - (s.catX + HALF_W), ly = y - GROUND_Y;
  if (part === 1) {
    const dx = lx - rig.head.x, dy = ly - rig.head.y;
    return -Math.sin(rig.headA) * dx + Math.cos(rig.headA) * dy > 2.6 ? "chin" : "head";
  }
  if (a.rig.roll < 0) return "belly";
  if (s.mode === "sleep" || part === 4) return "back";
  // 軀幹與腳：靠背側算背，靠胸腹側算肚子
  const dx = rig.hip.x - rig.chest.x, dy = rig.hip.y - rig.chest.y;
  const v = ((lx - rig.chest.x) * -dy + (ly - rig.chest.y) * dx) * (rig.face >= 0 ? 1 : -1);
  return v > 0 ? "belly" : "back";
}
