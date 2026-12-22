/**
 * 「療癒貓咪」16-bit 像素風繪製引擎、6 款花色、5 款精細配件、192×96 溫馨房間與純工具函式。
 *
 * 全部以純資料與 Canvas 2D 像素方格繪製（零外部圖片與網路資源），
 * 採 192×96 邏輯畫布對應 384×192 顯示區（精準 2× 整數像素倍率），確保深淺主題皆清晰銳利。
 */

import {
  CAT_SPRITES as BASE_SPRITES,
  FLOOR_ROW,
  SPRITE_H,
  SPRITE_W,
  WALK_CYCLE,
  type CatPose as BasePose,
} from "./catSprites.ts";
import { CAT_INTERACTION_SPRITES } from "./catInteractionSprites.ts";

export type CatPose = BasePose | keyof typeof CAT_INTERACTION_SPRITES;
export const CAT_SPRITES: Record<CatPose, readonly string[]> = { ...BASE_SPRITES, ...CAT_INTERACTION_SPRITES };
export { FLOOR_ROW, SPRITE_H, SPRITE_W, WALK_CYCLE };

export type CoatId = "orange" | "calico" | "tuxedo" | "tabby" | "white" | "black";
export type AccessoryId = "none" | "bell" | "bow" | "scarf" | "glasses" | "crown";
export type TimePhase = "morning" | "day" | "sunset" | "night";

export interface CoatPalette {
  id: CoatId;
  label: string;
  swatch: string;
  outline: string;
  base: string;
  shadow: string;
  light: string;
  patch: string;
  patch2: string;
  pink: string;
  eye: string;
  white: string;
}

export interface AccessoryDef {
  id: AccessoryId;
  label: string;
  unlockLevel: number;
}

export const COAT_PALETTES: readonly CoatPalette[] = [
  {
    id: "orange",
    label: "橘貓",
    swatch: "#F3B364",
    outline: "#4A2B1D",
    base: "#F3B364",
    shadow: "#DE9048",
    light: "#FCECD5",
    patch: "#C26C2F",
    patch2: "#B25E26",
    pink: "#F29CA3",
    eye: "#261816",
    white: "#FFFFFF",
  },
  {
    id: "calico",
    label: "三花",
    swatch: "#EE8B3B",
    outline: "#382A30",
    base: "#FAF5EE",
    shadow: "#E0D6CA",
    light: "#FFFFFF",
    patch: "#EE8B3B",
    patch2: "#484454",
    pink: "#F69AA8",
    eye: "#261C22",
    white: "#FFFFFF",
  },
  {
    id: "tuxedo",
    label: "賓士",
    swatch: "#3A3E50",
    outline: "#161722",
    base: "#3A3E50",
    shadow: "#282B3A",
    light: "#F6F8FC",
    patch: "#2E3142",
    patch2: "#2E3142",
    pink: "#F496A8",
    eye: "#F5A81C",
    white: "#FFFFFF",
  },
  {
    id: "tabby",
    label: "虎斑",
    swatch: "#ADB6C6",
    outline: "#252A36",
    base: "#ADB6C6",
    shadow: "#858FA3",
    light: "#F1F5FA",
    patch: "#525B6E",
    patch2: "#606A7E",
    pink: "#F599AB",
    eye: "#22C55E",
    white: "#FFFFFF",
  },
  {
    id: "white",
    label: "白貓",
    swatch: "#F5F8FC",
    outline: "#3C4356",
    base: "#F8FBFE",
    shadow: "#D8E1F0",
    light: "#FFFFFF",
    patch: "#E7EDF7",
    patch2: "#E7EDF7",
    pink: "#FCA4B6",
    eye: "#0EA5E9",
    white: "#FFFFFF",
  },
  {
    id: "black",
    label: "黑貓",
    swatch: "#2E3140",
    outline: "#101018",
    base: "#2E3140",
    shadow: "#1E202C",
    light: "#44485E",
    patch: "#242735",
    patch2: "#242735",
    pink: "#E68298",
    eye: "#FACC15",
    white: "#FFFBEB",
  },
];

export const ACCESSORIES: readonly AccessoryDef[] = [
  { id: "none", label: "無", unlockLevel: 1 },
  { id: "bell", label: "招財鈴鐺", unlockLevel: 1 },
  { id: "bow", label: "紅領結", unlockLevel: 2 },
  { id: "scarf", label: "暖心圍巾", unlockLevel: 4 },
  { id: "glasses", label: "像素墨鏡", unlockLevel: 6 },
  { id: "crown", label: "主子皇冠", unlockLevel: 10 },
];

export function getCoatPalette(id: string): CoatPalette {
  return COAT_PALETTES.find((c) => c.id === id) ?? COAT_PALETTES[0];
}

/** 根據等級取得療癒稱號 */
export function catTitle(level: number): string {
  if (level >= 18) return "傳說招財貓";
  if (level >= 12) return "辦公室主子";
  if (level >= 8) return "罐頭鑑賞家";
  if (level >= 5) return "紙箱管理員";
  if (level >= 3) return "鍵盤監督員";
  return "奶貓學徒";
}

/** 將剩餘秒數格式化成 mm:ss */
export function formatCountdown(secs: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(secs) ? secs : 0));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

/** 累計陪伴時間顯示 */
export function formatCompanionTime(totalMinutes: number): string {
  const mins = Math.max(0, Math.floor(Number.isFinite(totalMinutes) ? totalMinutes : 0));
  if (mins === 0) return "剛開始陪伴";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `已陪伴 ${m} 分鐘`;
  if (m === 0) return `已陪伴 ${h} 小時`;
  return `已陪伴 ${h} 小時 ${m} 分`;
}

export function timeOfDayPhase(hour: number): TimePhase {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (h >= 6 && h < 11) return "morning";
  if (h >= 11 && h < 17) return "day";
  if (h >= 17 && h < 20) return "sunset";
  return "night";
}

export type DialogueKind = 
  | "pet" | "chin" | "back" | "belly" | "swat" | "eating"
  | "feed" | "smell" | "play" | "miss"
  | "wake" | "greet" | "levelup" | "reward" | "idle" | "hungry" | "lonely";

const DIALOGUES: Record<DialogueKind, readonly string[]> = {
  pet: [
    "呼嚕呼嚕～好舒服喵！",
    "蹭蹭你～工作辛苦了喵！",
    "再多摸兩下嘛～",
    "給你充個電，繼續加油喵！",
    "喵嗚～手手好溫暖～",
  ],
  chin: [
    "對對對…就是那裡喵～",
    "下巴再抓一下下嘛～",
    "呼嚕呼嚕呼嚕…",
  ],
  back: [
    "屁股自己翹起來了喵！",
    "順著毛摸，很懂喔～",
  ],
  belly: [
    "只給你摸一下下喔～",
    "肚肚軟軟的吧喵～",
    "本喵今天很信任你！",
  ],
  swat: [
    "好了好了，摸太久了啦！",
    "啪！肚肚額度用完了喵～",
  ],
  eating: [
    "先讓我吃完嘛喵～",
    "嚼嚼嚼…等等再摸～",
  ],
  smell: [
    "罐罐！罐罐！",
    "是開罐頭的聲音！",
  ],
  miss: [
    "咦？跑去哪了？",
    "差一點點喵！",
    "剛剛那是熱身啦！",
  ],
  greet: [
    "你回來啦喵！",
    "等你好久了喵～",
    "來了來了～今天也一起加油！",
  ],
  lonely: [
    "陪我玩一下嘛…",
    "摸摸我好不好喵？",
  ],
  feed: [
    "嗷嗚嗷嗚！最愛魚罐頭了！",
    "超好吃喵～今天也是好奴才！",
    "吃飽飽力氣全滿了喵！",
    "香噴噴的罐罐～幸福喵！",
  ],
  play: [
    "抓到了！看我的貓貓拳！",
    "喵哈！羽毛別跑～",
    "好刺激！再甩快一點喵！",
    "飛撲成功～我超敏捷吧！",
  ],
  wake: [
    "呼啊～伸個大懶腰喵！",
    "嗯？要準備開罐頭了嗎？",
    "我沒有睡著，只是閉目養神喵！",
  ],
  levelup: [
    "升等啦喵！感覺毛都更亮了！",
    "叮咚！本喵又變強一點了！",
  ],
  reward: [
    "陪伴滿 30 分鐘！收到新罐頭囉喵！",
    "咚咚！努力上班換到罐頭 +1 喵！",
  ],
  hungry: [
    "肚子咕嚕咕嚕叫了喵…",
    "聞到魚罐頭的味道了嗎喵？",
  ],
  idle: [
    "記得喝口水、轉轉脖子喵～",
    "我在角落乖乖陪你工作喵！",
    "需要截圖或標註我都看著喔～",
    "呼…今天的螢幕光暖暖的喵",
  ],
};

export function pickDialogue(kind: DialogueKind, seed: number): string {
  const list = DIALOGUES[kind];
  const idx = Math.abs(Math.floor(seed)) % list.length;
  return list[idx];
}

export interface PixelParticle {
  x: number;
  y: number;
  vy: number;
  vx: number;
  life: number;
  maxLife: number;
  kind: "heart" | "star" | "zzz" | "text";
  text?: string;
  color?: string;
}

export interface RoomRenderState {
  coat: CoatId;
  accessory: AccessoryId;
  pose: CatPose;
  catX: number;
  catY: number;
  /** 飛撲離地的高度；影子留在地面 */
  lift?: number;
  facingLeft: boolean;
  teasing: boolean;
  wandX: number;
  wandY: number;
  bowlFilled: boolean;
  dark: boolean;
  hour: number;
  frameTick: number;
  particles: readonly PixelParticle[];
}

/** 畫布邏輯像素解析度（192×96，精準 2× 整數倍率對應 384×192 顯示尺寸） */
export const ROOM_W = 192;
export const ROOM_H = 96;
export const FLOOR_Y = 62;

interface HeadAnchor {
  cx: number;
  crownY: number;
  eyeY: number;
  neckY: number;
  side: boolean;
  /** 頭歪一邊時，每往右一格要往下幾格 */
  slope?: number;
  /** 側躺：頭頂朝左、下巴朝右，配件跟著轉 90 度 */
  lying?: boolean;
}

/** 每個動作的頭部與頸部精準錨點（支援正面／側面兩種配件視角） */
const HEAD_ANCHOR: Record<CatPose, HeadAnchor> = {
  sit1: { cx: 22, crownY: 1, eyeY: 11, neckY: 19, side: false },
  sit2: { cx: 22, crownY: 1, eyeY: 11, neckY: 19, side: false },
  blink: { cx: 22, crownY: 1, eyeY: 11, neckY: 19, side: false },
  groom1: { cx: 19, crownY: 4, eyeY: 12, neckY: 20, side: false },
  groom2: { cx: 18, crownY: 4, eyeY: 12, neckY: 20, side: false },
  walk1: { cx: 11, crownY: 6, eyeY: 15, neckY: 22, side: true },
  walk2: { cx: 11, crownY: 7, eyeY: 15, neckY: 22, side: true },
  walk3: { cx: 11, crownY: 5, eyeY: 14, neckY: 21, side: true },
  walk4: { cx: 11, crownY: 7, eyeY: 15, neckY: 22, side: true },
  happy1: { cx: 22, crownY: 1, eyeY: 11, neckY: 19, side: false },
  happy2: { cx: 22, crownY: 1, eyeY: 11, neckY: 19, side: false },
  eat1: { cx: 10, crownY: 11, eyeY: 20, neckY: 26, side: true },
  eat2: { cx: 10, crownY: 12, eyeY: 21, neckY: 27, side: true },
  play1: { cx: 19, crownY: 15, eyeY: 23, neckY: 28, side: false },
  play2: { cx: 13, crownY: 4, eyeY: 13, neckY: 20, side: false },
  sleep1: { cx: 17, crownY: 17, eyeY: 25, neckY: 31, side: false },
  sleep2: { cx: 17, crownY: 17, eyeY: 25, neckY: 31, side: false },
  peek: { cx: 17, crownY: 17, eyeY: 25, neckY: 31, side: false },
  lookL: { cx: 21, crownY: 1, eyeY: 11, neckY: 19, side: false },
  lookR: { cx: 23, crownY: 1, eyeY: 11, neckY: 19, side: false },
  lookU: { cx: 22, crownY: 0, eyeY: 9, neckY: 19, side: false },
  tilt: { cx: 23, crownY: 2, eyeY: 12, neckY: 19, side: false, slope: 0.28 },
  pet1: { cx: 22, crownY: 3, eyeY: 12, neckY: 20, side: false },
  pet2: { cx: 23, crownY: 4, eyeY: 13, neckY: 21, side: false },
  chin1: { cx: 22, crownY: 0, eyeY: 8, neckY: 19, side: false },
  chin2: { cx: 21, crownY: 0, eyeY: 8, neckY: 19, side: false },
  yawn1: { cx: 22, crownY: 1, eyeY: 11, neckY: 19, side: false },
  yawn2: { cx: 22, crownY: 1, eyeY: 11, neckY: 20, side: false },
  meow1: { cx: 22, crownY: 1, eyeY: 10, neckY: 19, side: false },
  meow2: { cx: 22, crownY: 0, eyeY: 9, neckY: 19, side: false },
  crouch1: { cx: 19, crownY: 13, eyeY: 20, neckY: 28, side: false },
  crouch2: { cx: 19, crownY: 13, eyeY: 20, neckY: 28, side: false },
  rub1: { cx: 11, crownY: 6, eyeY: 15, neckY: 22, side: true },
  rub2: { cx: 11, crownY: 5, eyeY: 14, neckY: 21, side: true },
  belly1: { cx: 22, crownY: 1, eyeY: 11, neckY: 19, side: false, lying: true },
  belly2: { cx: 22, crownY: 1, eyeY: 11, neckY: 19, side: false, lying: true },
};

function drawSprite(
  ctx: CanvasRenderingContext2D,
  sprite: readonly string[],
  palette: CoatPalette,
  x: number,
  y: number,
  flipX: boolean,
) {
  const colorMap: Record<string, string> = {
    o: palette.outline,
    b: palette.base,
    s: palette.shadow,
    l: palette.light,
    p: palette.patch,
    q: palette.patch2,
    k: palette.pink,
    e: palette.eye,
    w: palette.white,
  };
  const rx = Math.round(x);
  const ry = Math.round(y);
  for (let row = 0; row < sprite.length; row++) {
    const line = sprite[row];
    for (let col = 0; col < line.length; col++) {
      const ch = line[col];
      if (ch === ".") continue;
      const color = colorMap[ch];
      if (!color) continue;
      const dx = flipX ? SPRITE_W - 1 - col : col;
      ctx.fillStyle = color;
      ctx.fillRect(rx + dx, ry + row, 1, 1);
    }
  }
}

function drawAccessory(
  ctx: CanvasRenderingContext2D,
  acc: AccessoryId,
  pose: CatPose,
  x: number,
  y: number,
  flipX: boolean,
) {
  if (acc === "none") return;
  const rx = Math.round(x);
  const ry = Math.round(y);
  const { cx, crownY, eyeY, neckY, side, slope = 0, lying = false } = HEAD_ANCHOR[pose];
  const put = (c: number, r: number, color: string) => {
    let col = c;
    let row = r + Math.round((c - cx) * slope);
    if (lying) {
      row = 27 - (c - cx);
      col = r + Math.round((27 - row) * 0.22);
    }
    if (col < 0 || col >= SPRITE_W || row < 0 || row >= SPRITE_H) return;
    const px = flipX ? SPRITE_W - 1 - col : col;
    ctx.fillStyle = color;
    ctx.fillRect(rx + px, ry + row, 1, 1);
  };

  if (acc === "crown") {
    const gold = "#FACC15";
    const hi = "#FEF08A";
    const shade = "#CA8A04";
    const gem = "#EF4444";
    const gem2 = "#38BDF8";
    for (const dx of [-4, 0, 4]) put(cx + dx, crownY, hi);
    for (const dx of [-4, -3, -1, 0, 1, 3, 4]) put(cx + dx, crownY + 1, gold);
    for (let dx = -4; dx <= 4; dx++) {
      put(cx + dx, crownY + 2, gold);
      put(cx + dx, crownY + 3, shade);
    }
    put(cx, crownY + 2, gem);
    put(cx - 2, crownY + 2, gem2);
    put(cx + 2, crownY + 2, gem2);
    return;
  }

  if (acc === "glasses") {
    const frame = "#111827";
    const lens = "#1E293B";
    const glare = "#93C5FD";
    if (side) {
      for (let dx = -6; dx <= 3; dx++) put(cx + dx, eyeY - 1, frame);
      for (const dx of [-5, -4, -3, -2]) {
        put(cx + dx, eyeY, lens);
        put(cx + dx, eyeY + 1, lens);
      }
      put(cx - 4, eyeY, glare);
      put(cx - 3, eyeY, glare);
      for (const dx of [-6, -1]) {
        put(cx + dx, eyeY, frame);
        put(cx + dx, eyeY + 1, frame);
      }
      for (let dx = -5; dx <= -2; dx++) put(cx + dx, eyeY + 2, frame);
    } else {
      for (let dx = -6; dx <= 6; dx++) put(cx + dx, eyeY - 1, frame);
      for (const lx of [-5, -4, -3, 3, 4, 5]) {
        put(cx + lx, eyeY, lens);
        put(cx + lx, eyeY + 1, lens);
      }
      put(cx - 5, eyeY, glare);
      put(cx + 3, eyeY, glare);
      for (const bx of [-6, -2, 2, 6]) {
        put(cx + bx, eyeY, frame);
        put(cx + bx, eyeY + 1, frame);
      }
      for (const dx of [-5, -4, -3, 3, 4, 5]) put(cx + dx, eyeY + 2, frame);
    }
    return;
  }

  if (pose === "sleep1" || pose === "sleep2" || pose === "peek") return;

  if (acc === "bell") {
    const start = side ? -5 : -5;
    const end = side ? 6 : 5;
    for (let dx = start; dx <= end; dx++) {
      put(cx + dx, neckY, "#E11D48");
      put(cx + dx, neckY + 1, "#9F1239");
    }
    const bx = side ? cx - 2 : cx;
    for (const dy of [1, 2, 3]) {
      for (const dx of [-1, 0, 1]) put(bx + dx, neckY + dy, "#FACC15");
    }
    put(bx - 1, neckY + 1, "#FEF08A");
    put(bx, neckY + 3, "#CA8A04");
    put(bx + 1, neckY + 3, "#CA8A04");
    return;
  }

  if (acc === "bow") {
    const red = "#E11D48";
    const bright = "#FB7185";
    const dark = "#881337";
    const bx = side ? cx - 1 : cx;
    for (const dx of [-4, -3, 3, 4]) {
      put(bx + dx, neckY - 1, red);
      put(bx + dx, neckY, bright);
      put(bx + dx, neckY + 1, red);
    }
    for (const dx of [-2, 2]) {
      put(bx + dx, neckY, red);
      put(bx + dx, neckY + 1, red);
    }
    for (const dx of [-1, 0, 1]) {
      put(bx + dx, neckY, dark);
      put(bx + dx, neckY + 1, dark);
    }
    return;
  }

  if (acc === "scarf") {
    const start = side ? -5 : -6;
    const end = side ? 7 : 6;
    for (let dx = start; dx <= end; dx++) {
      const even = Math.abs(dx) % 2 === 0;
      put(cx + dx, neckY - 1, even ? "#EF4444" : "#FEF2F2");
      put(cx + dx, neckY, even ? "#EF4444" : "#FEF2F2");
      put(cx + dx, neckY + 1, even ? "#B91C1C" : "#FCA5A5");
    }
    const tx = side ? cx + 4 : cx + 3;
    for (let dy = 2; dy <= 5; dy++) {
      const even = dy % 2 === 0;
      put(tx, neckY + dy, even ? "#EF4444" : "#FEF2F2");
      put(tx + 1, neckY + dy, even ? "#B91C1C" : "#FCA5A5");
    }
  }
}

function drawMiniHeart(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
  const rx = Math.round(x);
  const ry = Math.round(y);
  ctx.fillStyle = color;
  ctx.fillRect(rx - 3, ry - 2, 2, 2);
  ctx.fillRect(rx + 1, ry - 2, 2, 2);
  ctx.fillRect(rx - 2, ry - 1, 4, 2);
  ctx.fillRect(rx - 1, ry + 1, 2, 1);
  ctx.fillRect(rx, ry + 2, 1, 1);
}

function drawMiniStar(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
  const rx = Math.round(x);
  const ry = Math.round(y);
  ctx.fillStyle = color;
  ctx.fillRect(rx, ry - 2, 1, 5);
  ctx.fillRect(rx - 2, ry, 5, 1);
  ctx.fillStyle = "#FEF9C3";
  ctx.fillRect(rx, ry, 1, 1);
}

function drawMiniZ(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
  const rx = Math.round(x);
  const ry = Math.round(y);
  ctx.fillStyle = color;
  ctx.fillRect(rx, ry, 5, 1);
  ctx.fillRect(rx + 3, ry + 1, 1, 1);
  ctx.fillRect(rx + 2, ry + 2, 1, 1);
  ctx.fillRect(rx + 1, ry + 3, 1, 1);
  ctx.fillRect(rx, ry + 4, 5, 1);
}

/** 繪製整個 192×96 溫馨 16-bit 像素貓咪房間與動態貓咪 */
export function renderCatRoom(ctx: CanvasRenderingContext2D, st: RoomRenderState) {
  ctx.imageSmoothingEnabled = false;
  const phase = timeOfDayPhase(st.hour);

  // 1. 牆壁、柔和直條壁紙與木質護牆腰板
  const wallBg = st.dark ? "#1E2230" : "#F6EFE4";
  const wallStripe = st.dark ? "#232838" : "#EFE6D8";
  const wainscot = st.dark ? "#282634" : "#E5D5BE";
  const wainscotLine = st.dark ? "#333044" : "#D6C1A3";
  const trimColor = st.dark ? "#3C3A50" : "#C5AC89";

  ctx.fillStyle = wallBg;
  ctx.fillRect(0, 0, ROOM_W, FLOOR_Y);
  ctx.fillStyle = wallStripe;
  for (let x = 0; x < ROOM_W; x += 10) {
    ctx.fillRect(x, 0, 3, FLOOR_Y - 15);
  }
  ctx.fillStyle = wainscot;
  ctx.fillRect(0, FLOOR_Y - 15, ROOM_W, 15);
  ctx.fillStyle = wainscotLine;
  for (let x = 8; x < ROOM_W; x += 16) {
    ctx.fillRect(x, FLOOR_Y - 13, 1, 11);
  }
  ctx.fillStyle = trimColor;
  ctx.fillRect(0, FLOOR_Y - 15, ROOM_W, 1);
  ctx.fillRect(0, FLOOR_Y - 2, ROOM_W, 2);

  // 2. 像素窗戶（清晨／晴空／夕陽／星空彎月）
  const wx = 132;
  const wy = 8;
  const ww = 44;
  const wh = 31;
  ctx.fillStyle = st.dark ? "#3A4056" : "#BCA384";
  ctx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
  const sky =
    phase === "morning"
      ? "#93C5FD"
      : phase === "day"
        ? "#60A5FA"
        : phase === "sunset"
          ? "#F59E6C"
          : "#141D36";
  ctx.fillStyle = sky;
  ctx.fillRect(wx, wy, ww, wh);
  if (phase === "night") {
    ctx.fillStyle = "#FEF08A";
    ctx.fillRect(wx + 30, wy + 5, 7, 7);
    ctx.fillStyle = sky;
    ctx.fillRect(wx + 33, wy + 5, 4, 4);
    ctx.fillStyle = st.frameTick % 44 < 22 ? "#FFFBEB" : "#94A3B8";
    ctx.fillRect(wx + 6, wy + 6, 1, 1);
    ctx.fillRect(wx + 16, wy + 11, 1, 1);
    ctx.fillRect(wx + 10, wy + 22, 1, 1);
    ctx.fillRect(wx + 36, wy + 20, 1, 1);
    ctx.fillRect(wx + 25, wy + 24, 1, 1);
    ctx.fillRect(wx + 18, wy + 4, 1, 1);
  } else {
    ctx.fillStyle = phase === "sunset" ? "#FDE047" : "#FEF9C3";
    ctx.fillRect(wx + 31, wy + 5, 7, 7);
    ctx.fillStyle = phase === "sunset" ? "#FDE68A" : "#FFFFFF";
    const drift = Math.floor((st.frameTick / 36) % 12);
    ctx.fillRect(wx + 5 + drift, wy + 9, 10, 3);
    ctx.fillRect(wx + 7 + drift, wy + 7, 6, 2);
  }
  ctx.fillStyle = st.dark ? "#4C536E" : "#D6C3A5";
  ctx.fillRect(wx + Math.floor(ww / 2) - 1, wy, 2, wh);
  ctx.fillRect(wx, wy + Math.floor(wh / 2) - 1, ww, 2);
  ctx.fillRect(wx - 4, wy + wh + 2, ww + 8, 3);
  // 窗台小花盆
  ctx.fillStyle = "#C26D4A";
  ctx.fillRect(wx + 5, wy + wh - 3, 7, 5);
  ctx.fillStyle = "#A35638";
  ctx.fillRect(wx + 4, wy + wh - 4, 9, 1);
  ctx.fillStyle = "#4ADE80";
  ctx.fillRect(wx + 5, wy + wh - 8, 7, 4);
  ctx.fillRect(wx + 7, wy + wh - 9, 3, 1);
  ctx.fillStyle = "#F472B6";
  ctx.fillRect(wx + 8, wy + wh - 9, 2, 2);

  // 3. 左側像素壁掛層板（彩色書本＋垂掛常春藤）與小魚掛畫
  ctx.fillStyle = st.dark ? "#46425A" : "#BFA27E";
  ctx.fillRect(10, 31, 46, 3);
  ctx.fillStyle = st.dark ? "#333044" : "#9E8260";
  ctx.fillRect(13, 34, 3, 3);
  ctx.fillRect(50, 34, 3, 3);
  // 五本立體彩色小書
  ctx.fillStyle = "#EF4444";
  ctx.fillRect(13, 21, 4, 10);
  ctx.fillStyle = "#FCA5A5";
  ctx.fillRect(14, 23, 2, 1);
  ctx.fillStyle = "#38BDF8";
  ctx.fillRect(17, 23, 4, 8);
  ctx.fillStyle = "#F59E0B";
  ctx.fillRect(21, 20, 4, 11);
  ctx.fillStyle = "#A78BFA";
  ctx.fillRect(25, 24, 4, 7);
  ctx.fillStyle = "#34D399";
  ctx.fillRect(29, 22, 3, 9);
  // 垂掛常春藤盆栽
  ctx.fillStyle = "#D97757";
  ctx.fillRect(42, 25, 8, 6);
  ctx.fillStyle = "#B45B3E";
  ctx.fillRect(41, 24, 10, 1);
  ctx.fillStyle = "#22C55E";
  ctx.fillRect(41, 21, 10, 3);
  ctx.fillRect(43, 20, 6, 1);
  ctx.fillRect(49, 27, 3, 4);
  ctx.fillRect(50, 31, 3, 4);
  ctx.fillRect(49, 35, 2, 4);
  ctx.fillStyle = "#4ADE80";
  ctx.fillRect(42, 21, 3, 1);
  ctx.fillRect(50, 32, 1, 2);

  // 小魚相框
  ctx.fillStyle = st.dark ? "#3D4258" : "#C4A882";
  ctx.fillRect(74, 12, 30, 19);
  ctx.fillStyle = st.dark ? "#262B3C" : "#FFFDF8";
  ctx.fillRect(77, 15, 24, 13);
  ctx.fillStyle = "#38BDF8";
  ctx.fillRect(82, 20, 10, 4);
  ctx.fillRect(85, 18, 4, 8);
  ctx.fillRect(93, 19, 3, 6);
  ctx.fillStyle = "#BAE6FD";
  ctx.fillRect(86, 20, 3, 1);
  ctx.fillStyle = st.dark ? "#0F172A" : "#1E293B";
  ctx.fillRect(84, 21, 1, 1);

  // 4. 木紋地板
  ctx.fillStyle = st.dark ? "#29222A" : "#DFC5A2";
  ctx.fillRect(0, FLOOR_Y, ROOM_W, ROOM_H - FLOOR_Y);
  ctx.fillStyle = st.dark ? "#201A21" : "#D0B28B";
  for (let y = FLOOR_Y + 8; y < ROOM_H; y += 8) {
    ctx.fillRect(0, y, ROOM_W, 1);
  }
  for (let x = 18; x < ROOM_W; x += 36) {
    ctx.fillRect(x, FLOOR_Y, 1, 8);
    ctx.fillRect(x + 18, FLOOR_Y + 8, 1, 8);
    ctx.fillRect(x + 8, FLOOR_Y + 16, 1, 8);
    ctx.fillRect(x + 26, FLOOR_Y + 24, 1, 10);
  }

  // 5. 柔和斜射窗光
  ctx.save();
  ctx.fillStyle =
    phase === "night"
      ? "rgba(147, 197, 253, 0.07)"
      : phase === "sunset"
        ? "rgba(251, 146, 60, 0.12)"
        : "rgba(254, 243, 199, 0.17)";
  ctx.beginPath();
  ctx.moveTo(wx, wy + wh + 3);
  ctx.lineTo(wx + ww, wy + wh + 3);
  ctx.lineTo(wx + ww - 26, ROOM_H);
  ctx.lineTo(wx - 38, ROOM_H);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 6. 溫馨編織流蘇地墊
  const rugX = 46;
  const rugY = FLOOR_Y + 8;
  const rugW = 104;
  const rugH = 22;
  ctx.fillStyle = st.dark ? "#3D324A" : "#E8B7A3";
  ctx.fillRect(rugX, rugY, rugW, rugH);
  ctx.fillStyle = st.dark ? "#524264" : "#F5D7C8";
  ctx.fillRect(rugX + 3, rugY + 3, rugW - 6, rugH - 6);
  ctx.fillStyle = st.dark ? "#6D5685" : "#E09E86";
  ctx.fillRect(rugX + 6, rugY + 5, rugW - 12, 1);
  ctx.fillRect(rugX + 6, rugY + rugH - 6, rugW - 12, 1);
  ctx.fillStyle = st.dark ? "#826C9B" : "#FFF5EB";
  for (let fy = rugY + 2; fy < rugY + rugH - 1; fy += 3) {
    ctx.fillRect(rugX - 3, fy, 3, 1);
    ctx.fillRect(rugX + rugW, fy, 3, 1);
  }

  // 右下角像素毛線球小玩具
  const yx = 166;
  const yy = FLOOR_Y + 20;
  ctx.fillStyle = "#261C2C";
  ctx.fillRect(yx, yy - 1, 9, 10);
  ctx.fillRect(yx - 1, yy, 11, 8);
  ctx.fillStyle = "#F472B6";
  ctx.fillRect(yx, yy, 9, 8);
  ctx.fillStyle = "#FBCFE8";
  ctx.fillRect(yx + 2, yy + 1, 5, 1);
  ctx.fillRect(yx + 1, yy + 3, 6, 1);
  ctx.fillRect(yx + 3, yy + 5, 4, 1);
  ctx.fillStyle = "#EC4899";
  ctx.fillRect(yx + 9, yy + 6, 5, 1);
  ctx.fillRect(yx + 13, yy + 5, 3, 1);

  // 7. 像素陶瓷貓碗（左側，正面小魚標誌＋滿出來的鮭魚罐頭）
  const bx = 10;
  const by = FLOOR_Y + 17;
  ctx.fillStyle = "#261C2C";
  ctx.fillRect(bx - 1, by + 2, 22, 10);
  ctx.fillStyle = "#38BDF8";
  ctx.fillRect(bx, by + 3, 20, 8);
  ctx.fillStyle = "#7DD3FC";
  ctx.fillRect(bx + 1, by + 3, 18, 2);
  ctx.fillStyle = "#0284C7";
  ctx.fillRect(bx, by + 9, 20, 2);
  // 白色小魚圖樣
  ctx.fillStyle = "#E0F2FE";
  ctx.fillRect(bx + 7, by + 6, 5, 2);
  ctx.fillRect(bx + 12, by + 5, 2, 4);
  if (st.bowlFilled) {
    ctx.fillStyle = "#F97316";
    ctx.fillRect(bx + 3, by, 14, 3);
    ctx.fillStyle = "#FDBA74";
    ctx.fillRect(bx + 5, by - 1, 10, 2);
    ctx.fillStyle = "#FB7185";
    ctx.fillRect(bx + 7, by, 6, 1);
  } else {
    ctx.fillStyle = "#1E293B";
    ctx.fillRect(bx + 3, by + 2, 14, 1);
  }

  // 8. 貓咪落地柔和陰影（對齊 FLOOR_ROW）
  const palette = getCoatPalette(st.coat);
  const sprite = CAT_SPRITES[st.pose];
  const flipX = !st.facingLeft;
  const widePose =
    st.pose.startsWith("walk") ||
    st.pose.startsWith("sleep") ||
    st.pose.startsWith("eat") ||
    st.pose.startsWith("play") ||
    st.pose.startsWith("belly") ||
    st.pose.startsWith("crouch") ||
    st.pose.startsWith("rub") ||
    st.pose === "peek";
  const shadowW = widePose ? 38 : 26;
  const shadowX = Math.round(st.catX + (SPRITE_W - shadowW) / 2);
  const shadowY = Math.round(st.catY + FLOOR_ROW);
  ctx.fillStyle = st.dark ? "rgba(0,0,0,0.34)" : "rgba(70,45,30,0.18)";
  ctx.fillRect(shadowX + 2, shadowY - 1, shadowW - 4, 1);
  ctx.fillRect(shadowX, shadowY, shadowW, 2);
  ctx.fillRect(shadowX + 2, shadowY + 2, shadowW - 4, 1);

  // 9. 繪製 52×38 像素貓咪與配件
  const drawY = st.catY - (st.lift ?? 0);
  drawSprite(ctx, sprite, palette, st.catX, drawY, flipX);
  drawAccessory(ctx, st.accessory, st.pose, st.catX, drawY, flipX);

  // 10. 逗貓棒（逗貓模式開啟時跟隨滑鼠）
  if (st.teasing) {
    const tx = Math.round(st.wandX);
    const ty = Math.round(st.wandY);
    const sway = Math.round(Math.sin(st.frameTick * 0.25) * 2);
    ctx.strokeStyle = "#FDE68A";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(tx + 18, ty - 18);
    ctx.lineTo(tx + 3, ty - 3);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.7)";
    ctx.beginPath();
    ctx.moveTo(tx + 3, ty - 3);
    ctx.lineTo(tx + sway, ty + 4);
    ctx.stroke();
    ctx.fillStyle = "#F43F5E";
    ctx.fillRect(tx + sway - 3, ty + 3, 6, 4);
    ctx.fillStyle = "#FB7185";
    ctx.fillRect(tx + sway - 4, ty + 4, 3, 3);
    ctx.fillStyle = "#FACC15";
    ctx.fillRect(tx + sway + 2, ty + 4, 3, 2);
  }

  // 11. 純像素粒子（愛心 / 星星 / Zzz）
  for (const p of st.particles) {
    const alpha = Math.max(0, Math.min(1, p.life / p.maxLife));
    ctx.save();
    ctx.globalAlpha = alpha;
    if (p.kind === "heart") {
      drawMiniHeart(ctx, p.x, p.y, p.color ?? "#FB7185");
    } else if (p.kind === "star") {
      drawMiniStar(ctx, p.x, p.y, p.color ?? "#FACC15");
    } else if (p.kind === "zzz") {
      drawMiniZ(ctx, p.x, p.y, st.dark ? "#CBD5E1" : "#64748B");
    }
    ctx.restore();
  }
}
