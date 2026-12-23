/**
 * 療癒貓咪的行為模擬：純邏輯、不碰 DOM 與後端，方便單元測試。
 *
 * - 所有時間都用「視窗開著的毫秒數」(s.t) 計算，與螢幕更新率無關；視窗收起時時鐘也停住，
 *   所以重新打開不會因為離開太久就立刻睡著。
 * - stepCat 只回報發生了什麼事 (SimEvent)，台詞、經驗值與粒子由畫面元件處理。
 */
import { BOWL_CX, FLOOR_Y, ROOM_W } from "./room.ts";

export type PetZone = "head" | "chin" | "back" | "belly";

export type SimMode =
  | "idle"
  | "walk"
  | "groom"
  | "sleep"
  | "peek"
  | "yawn"
  | "stretch"
  | "look_up"
  | "happy"
  | "tilt"
  | "beg"
  | "go_eat"
  | "eat"
  | "crouch"
  | "pounce"
  | "caught"
  | "pet_head"
  | "pet_chin"
  | "pet_back"
  | "pet_belly"
  | "swat";

export type SimEvent =
  | { type: "eat_start" }
  | { type: "eat_done" }
  | { type: "pounce"; hit: boolean }
  | { type: "swat" }
  | { type: "stroke" }
  | { type: "heart" }
  | { type: "zzz" }
  | { type: "beg"; why: "hungry" | "lonely" };

export interface SimContext {
  mood: number;
  hunger: number;
  teasing: boolean;
}

interface Stroke {
  zone: PetZone;
  /** 真正有在來回撫摸的累計毫秒數（按著不動不算） */
  ms: number;
  tickMs: number;
  lastMoveAt: number;
}

export interface CatSim {
  t: number;
  mode: SimMode;
  since: number;
  until: number;
  queue: Array<{ mode: SimMode; ms: number }>;
  catX: number;
  targetX: number;
  speed: number;
  facingLeft: boolean;
  walkDist: number;
  /** 瞇眼蹭過來的走法 */
  rubbing: boolean;
  nextRubAt: number;
  lift: number;
  jumpFrom: number;
  jumpTo: number;
  lastInteract: number;
  bowlFilled: boolean;
  cursor: { x: number; y: number; at: number } | null;
  wandX: number;
  wandY: number;
  wandHotUntil: number;
  stroke: Stroke | null;
  heartAt: number;
}

/** catX 到貓身體中央的距離 */
export const HALF_W = 26;
/** 吃飯時嘴巴在身體中央左方約 10 像素，停在這裡剛好對準碗的中心 */
export const BOWL_EAT_X = BOWL_CX + 10 - HALF_W;
/** 討食時坐在碗旁邊 */
const BOWL_BEG_X = 28;
export const HUNGRY_AT = 35;
export const LONELY_AT = 30;
export const HAPPY_AT = 80;
export const SLEEP_AFTER_MS = 22_000;
/** 摸肚子累計超過這麼久就會被輕拍一掌 */
export const BELLY_LIMIT_MS = 2_200;

const HOME_X = 70;
const MIN_X = 4;
const MAX_X = ROOM_W - HALF_W * 2 - 4;
const STROKE_TICK_MS = 2_500;
const POUNCE_MS = 420;
const POUNCE_REACH = 46;
const CHASE_NEAR = 26;
const SPEED_STROLL = 0.024;
const SPEED_TROT = 0.046;
const SPEED_RUN = 0.07;

const ZONE_MODE: Record<PetZone, SimMode> = {
  head: "pet_head",
  chin: "pet_chin",
  back: "pet_back",
  belly: "pet_belly",
};

const clampX = (x: number) => Math.max(MIN_X, Math.min(MAX_X, x));
const center = (s: CatSim) => s.catX + HALF_W;

export function createCatSim(): CatSim {
  return {
    t: 0,
    mode: "idle",
    since: 0,
    until: 2_400,
    queue: [],
    catX: HOME_X,
    targetX: HOME_X,
    speed: SPEED_STROLL,
    facingLeft: true,
    walkDist: 0,
    rubbing: false,
    nextRubAt: 6_000,
    lift: 0,
    jumpFrom: HOME_X,
    jumpTo: HOME_X,
    lastInteract: 0,
    bowlFilled: false,
    cursor: null,
    wandX: 124,
    wandY: 48,
    wandHotUntil: 0,
    stroke: null,
    heartAt: 0,
  };
}

function enter(s: CatSim, mode: SimMode, ms: number, queue: CatSim["queue"] = []) {
  s.mode = mode;
  s.since = s.t;
  s.until = s.t + ms;
  s.queue = queue;
  s.lift = 0;
  if (mode !== "walk") s.rubbing = false;
}

function walkTo(s: CatSim, x: number, speed: number, queue: CatSim["queue"] = []) {
  enter(s, "walk", Infinity, queue);
  s.rubbing = false;
  s.targetX = clampX(x);
  s.speed = speed;
}

function next(s: CatSim, idleMs = 2_400) {
  const q = s.queue.shift();
  if (q) enter(s, q.mode, q.ms, s.queue);
  else enter(s, "idle", idleMs);
}

/** 正在走去吃或正在吃：任何互動都不能打斷，否則罐頭會白白消失 */
export function isEating(s: CatSim): boolean {
  return s.mode === "go_eat" || s.mode === "eat";
}

export function isAsleep(s: CatSim): boolean {
  return s.mode === "sleep" || s.mode === "peek";
}

export type Greeting = "none" | "look" | "run" | "wake" | "hungry";

/** 視窗打開（或切到貓咪）時的迎接方式，awayMs 為離開多久；null 代表這次啟動後第一次見面 */
export function greetCat(s: CatSim, awayMs: number | null, hunger: number): Greeting {
  s.lastInteract = s.t;
  s.stroke = null;
  s.cursor = null;
  if (isEating(s)) return "none";
  if (hunger <= HUNGRY_AT) {
    s.catX = clampX(BOWL_BEG_X + 30);
    s.facingLeft = true;
    walkTo(s, BOWL_BEG_X, SPEED_TROT, [{ mode: "beg", ms: 5_000 }]);
    return "hungry";
  }
  if (awayMs !== null && awayMs < 60_000) {
    enter(s, "look_up", 1_100);
    return "look";
  }
  if (awayMs !== null && awayMs >= 20 * 60_000) {
    enter(s, "sleep", 500, [
      { mode: "peek", ms: 900 },
      { mode: "yawn", ms: 1_500 },
      { mode: "stretch", ms: 1_300 },
      { mode: "look_up", ms: 1_200 },
    ]);
    return "wake";
  }
  s.catX = s.catX < ROOM_W / 2 - HALF_W ? MAX_X - 8 : MIN_X + 12;
  walkTo(s, HOME_X, SPEED_RUN, [{ mode: "happy", ms: 1_500 }, { mode: "look_up", ms: 1_000 }]);
  return "run";
}

export function feedCat(s: CatSim) {
  s.lastInteract = s.t;
  s.stroke = null;
  s.bowlFilled = true;
  enter(s, "go_eat", Infinity);
}

export function cheerCat(s: CatSim, ms = 1_500) {
  if (isEating(s) || s.stroke || s.mode === "pounce") return;
  s.lastInteract = s.t;
  enter(s, "happy", ms);
}

/** 記錄游標位置（房間座標）；有動靜牠就不會睡著 */
export function moveCursor(s: CatSim, x: number, y: number) {
  s.cursor = { x, y, at: s.t };
  if (!isAsleep(s)) s.lastInteract = s.t;
}

export function moveWand(s: CatSim, x: number, y: number) {
  const nx = Math.max(12, Math.min(ROOM_W - 12, x));
  const ny = Math.max(16, Math.min(FLOOR_Y + 12, y));
  if (Math.hypot(nx - s.wandX, ny - s.wandY) >= 1.5) s.wandHotUntil = Math.max(s.wandHotUntil, s.t + 500);
  s.wandX = nx;
  s.wandY = ny;
  s.lastInteract = s.t;
}

/** 點一下甩動羽毛：就算滑鼠停住，牠也會追過來撲一次 */
export function flickWand(s: CatSim) {
  s.lastInteract = s.t;
  s.wandHotUntil = Math.max(s.wandHotUntil, s.t + 4_000);
}

export function startTease(s: CatSim) {
  s.lastInteract = s.t;
  s.stroke = null;
  s.wandHotUntil = 0;
  if (!isEating(s)) enter(s, "look_up", 500);
}

/** 點空地：地板就慢慢走過去，牆上就歪頭看 */
export function pokeRoom(s: CatSim, x: number, y: number) {
  s.lastInteract = s.t;
  if (isEating(s) || s.mode === "pounce" || isAsleep(s)) return;
  if (y >= FLOOR_Y - 2) walkTo(s, x - HALF_W, SPEED_TROT, [{ mode: "tilt", ms: 1_000 }]);
  else {
    enter(s, "tilt", 1_300);
  }
}

/** 開始撫摸某個部位；吃飯與飛撲途中不受影響 */
export function strokeStart(s: CatSim, zone: PetZone) {
  s.lastInteract = s.t;
  if (isEating(s) || s.mode === "pounce") return;
  s.stroke = { zone, ms: 0, tickMs: 0, lastMoveAt: -1_000 };
  enter(s, ZONE_MODE[zone], Infinity);
}

/** zone 為手目前所在的部位（由畫面查得），離開身體時傳 null */
export function strokeMove(s: CatSim, zone: PetZone | null) {
  const st = s.stroke;
  if (!st) return;
  st.lastMoveAt = s.t;
  s.lastInteract = s.t;
  // 坐著被摸時，手移到別的部位牠會跟著換反應；翻肚與摸背維持到放手為止
  if ((st.zone === "head" || st.zone === "chin") && zone && zone !== st.zone) {
    st.zone = zone;
    st.ms = 0;
    enter(s, ZONE_MODE[zone], Infinity);
  }
}

export function strokeEnd(s: CatSim) {
  if (!s.stroke) return;
  s.stroke = null;
  // 只點一下也看得到完整反應
  s.until = Math.max(s.since + 1_100, s.t + 350);
  s.queue = [{ mode: "happy", ms: 900 }];
}

/** 按鈕或鍵盤摸頭：沒有游標位置，直接演一次 */
export function petOnce(s: CatSim) {
  strokeStart(s, "head");
  strokeEnd(s);
}

function advance(s: CatSim, target: number, speed: number, dt: number): boolean {
  const dx = target - s.catX;
  if (Math.abs(dx) <= 1.2) {
    s.catX = target;
    return true;
  }
  const d = Math.sign(dx) * Math.min(Math.abs(dx), dt * speed);
  s.facingLeft = dx < 0;
  s.catX += d;
  s.walkDist += Math.abs(d);
  return false;
}

/** 推進 dt 毫秒，回傳這段期間發生的事 */
export function stepCat(s: CatSim, dt: number, ctx: SimContext, rng: () => number = Math.random): SimEvent[] {
  const ev: SimEvent[] = [];
  s.t += dt;
  const hearts = (every: number) => {
    if (s.t - s.heartAt >= every) {
      s.heartAt = s.t;
      ev.push({ type: "heart" });
    }
  };

  if (s.mode === "go_eat") {
    if (advance(s, BOWL_EAT_X, SPEED_TROT, dt)) {
      s.facingLeft = true;
      enter(s, "eat", 2_600);
      ev.push({ type: "eat_start" });
    }
    return ev;
  }
  if (s.mode === "eat") {
    hearts(650);
    if (s.t >= s.until) {
      s.bowlFilled = false;
      s.lastInteract = s.t;
      walkTo(s, BOWL_BEG_X, SPEED_TROT, [{ mode: "happy", ms: 1_100 }]); // 退到碗旁邊，坐下時才不會被碗擋住
      ev.push({ type: "eat_done" });
    }
    return ev;
  }

  if (s.stroke) {
    const st = s.stroke;
    if (s.t - st.lastMoveAt < 250) {
      st.ms += dt;
      st.tickMs += dt;
      hearts(700);
      if (st.tickMs >= STROKE_TICK_MS) {
        st.tickMs = 0;
        ev.push({ type: "stroke" });
      }
      if (st.zone === "belly" && st.ms >= BELLY_LIMIT_MS) {
        s.stroke = null;
        enter(s, "swat", 800, [{ mode: "tilt", ms: 900 }]);
        ev.push({ type: "swat" });
      }
    }
    return ev;
  }

  if (s.mode === "pounce") {
    const k = Math.min(1, (s.t - s.since) / POUNCE_MS);
    s.catX = s.jumpFrom + (s.jumpTo - s.jumpFrom) * k;
    s.lift = Math.sin(Math.PI * k) * 12;
    if (k >= 1) {
      // 羽毛還在落點附近、也沒舉得太高才算抓到
      const hit = Math.abs(s.wandX - center(s)) <= 24 && s.wandY >= 30;
      enter(s, hit ? "caught" : "tilt", hit ? 900 : 1_100);
      s.wandHotUntil = s.t;
      s.lastInteract = s.t;
      ev.push({ type: "pounce", hit });
    }
    return ev;
  }
  if (s.mode === "crouch") {
    s.facingLeft = s.wandX < center(s);
    if (!ctx.teasing) enter(s, "idle", 1_500);
    else if (s.t >= s.until) {
      const dx = Math.max(-POUNCE_REACH, Math.min(POUNCE_REACH, s.wandX - center(s)));
      s.jumpFrom = s.catX;
      s.jumpTo = clampX(s.catX + dx);
      enter(s, "pounce", POUNCE_MS);
    }
    return ev;
  }

  if (ctx.teasing && (s.mode === "idle" || s.mode === "walk" || s.mode === "groom" || isAsleep(s))) {
    s.lastInteract = s.t;
    const gap = s.wandX - center(s);
    if (s.t < s.wandHotUntil) {
      if (Math.abs(gap) > CHASE_NEAR && !(s.catX <= MIN_X && gap < 0) && !(s.catX >= MAX_X && gap > 0)) {
        if (s.mode !== "walk") enter(s, "walk", Infinity);
        s.rubbing = false;
        advance(s, clampX(s.wandX - HALF_W), SPEED_TROT, dt);
      } else {
        enter(s, "crouch", 650 + rng() * 450);
      }
    } else if (s.mode !== "idle") {
      // 羽毛不動就坐著等，不會自己一直撲
      enter(s, "idle", 2_400);
    }
    return ev;
  }

  if (s.mode === "walk") {
    if (advance(s, s.targetX, s.speed, dt)) {
      const rubbed = s.rubbing;
      if (rubbed) ev.push({ type: "heart" });
      if (rubbed) enter(s, "happy", 1_300);
      else {
        next(s, 2_400 + rng() * 2_800);
        if ((s.mode as SimMode) === "beg") ev.push({ type: "beg", why: "hungry" });
      }
    }
    return ev;
  }

  if (s.mode === "sleep") {
    if (s.t - s.heartAt >= 1_100) {
      s.heartAt = s.t;
      ev.push({ type: "zzz" });
    }
    if (s.t >= s.until) next(s);
    return ev;
  }

  if (s.mode !== "idle") {
    if (s.t >= s.until) next(s);
    return ev;
  }

  // 發呆中：太久沒動靜就捲成毛球，否則依心情與飽食度決定下一步
  if (s.t - s.lastInteract > SLEEP_AFTER_MS) {
    enter(s, "sleep", Infinity);
  } else if (s.t >= s.until) {
    const roll = rng();
    if (ctx.hunger <= HUNGRY_AT && roll < 0.6) {
      walkTo(s, BOWL_BEG_X, SPEED_STROLL, [{ mode: "beg", ms: 4_200 }]);
    } else if (ctx.mood <= LONELY_AT && roll < 0.6) {
      enter(s, "beg", 3_200);
      ev.push({ type: "beg", why: "lonely" });
    } else if (ctx.mood >= HAPPY_AT && s.cursor && s.t - s.cursor.at < 6_000 && s.t >= s.nextRubAt) {
      walkTo(s, s.cursor.x - HALF_W, SPEED_STROLL);
      s.rubbing = true;
      s.nextRubAt = s.t + 14_000;
    } else if (roll < 0.45) {
      walkTo(s, 36 + rng() * 76, SPEED_STROLL);
    } else if (roll < 0.7) {
      enter(s, "groom", 2_600);
    } else {
      s.until = s.t + 2_000 + rng() * 2_000;
    }
  }
  return ev;
}
