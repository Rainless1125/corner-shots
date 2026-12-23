/**
 * 「療癒貓咪」房間繪製、花色與配件清單、台詞與純工具函式。貓本身由 catRig.ts 的骨架產生。
 *
 * 全部以 Canvas 2D 像素方格繪製（零外部圖片與網路資源），邏輯畫布 192×96。
 */

import { GRID_H, GRID_W, ORIGIN_X, ORIGIN_Y, SCALE, catColorTable, type AccessoryId, type CatGrid, type CoatId } from "./catRig.ts";
import { BOWL_CX, BOWL_RIM_Y, FLOOR_Y, ROOM_H, ROOM_W } from "./room.ts";

export { FLOOR_Y, ROOM_H, ROOM_W, type AccessoryId, type CoatId };
export type TimePhase = "morning" | "day" | "sunset" | "night";

export interface CoatPalette {
  id: CoatId;
  label: string;
  swatch: string;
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
    swatch: "#F2A23F",
  },
  {
    id: "calico",
    label: "三花",
    swatch: "#EE8B3B",
  },
  {
    id: "tuxedo",
    label: "賓士",
    swatch: "#3A3E50",
  },
  {
    id: "tabby",
    label: "虎斑",
    swatch: "#ADB6C6",
  },
  {
    id: "white",
    label: "白貓",
    swatch: "#F5F8FC",
  },
  {
    id: "black",
    label: "黑貓",
    swatch: "#2E3140",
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
  grid: CatGrid;
  /** 身體中央的 x 與腳底的 y（房間座標，可為小數） */
  catX: number;
  groundY: number;
  /** 影子寬度與離地高度 */
  shadowW: number;
  shadowDx: number;
  lift: number;
  teasing: boolean;
  wandX: number;
  wandY: number;
  bowlFilled: boolean;
  /** 這一餐吃掉的比例 0..1 */
  eaten: number;
  dark: boolean;
  hour: number;
  frameTick: number;
  particles: readonly PixelParticle[];
}

interface CatSheet {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  img: ImageData;
  px: Uint32Array;
}
let sheet: CatSheet | null = null;
const colorTable = new Uint32Array(64);
let colorCoat: CoatId | null = null;

function rgbaTable(coat: CoatId): Uint32Array {
  if (colorCoat !== coat) {
    colorCoat = coat;
    colorTable.fill(0);
    catColorTable(coat).forEach((hex, i) => {
      if (!hex) return;
      const n = parseInt(hex.slice(1), 16);
      colorTable[i] = (0xff000000 | ((n & 255) << 16) | (n & 0xff00) | (n >> 16)) >>> 0;
    });
  }
  return colorTable;
}

function catSheet(): CatSheet | null {
  if (sheet) return sheet;
  const canvas = Object.assign(document.createElement("canvas"), { width: GRID_W, height: GRID_H });
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const img = ctx.createImageData(GRID_W, GRID_H);
  sheet = { canvas, ctx, img, px: new Uint32Array(img.data.buffer) };
  return sheet;
}

/** 貓先畫到自己的小畫布（整個程式只有一張，重複使用），再以實體像素為單位貼上，移動才會平滑 */
function drawCat(ctx: CanvasRenderingContext2D, st: RoomRenderState) {
  const s = catSheet();
  if (!s) return;
  const table = rgbaTable(st.coat), mat = st.grid.mat;
  for (let i = 0; i < mat.length; i++) s.px[i] = table[mat[i]];
  s.ctx.putImageData(s.img, 0, 0);
  const k = ctx.getTransform().a || 1;
  ctx.drawImage(s.canvas, Math.round((st.catX - ORIGIN_X / SCALE) * k) / k, st.groundY - ORIGIN_Y / SCALE, GRID_W / SCALE, GRID_H / SCALE);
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

  // 7. 碗裡的罐頭先畫，碗身在貓之後才畫：低頭吃時臉會埋進碗裡
  const bx = BOWL_CX - 10;
  const by = BOWL_RIM_Y;
  if (st.bowlFilled && st.eaten === 0) {
    ctx.fillStyle = "#F97316";
    ctx.fillRect(bx + 3, by - 2, 14, 3);
    ctx.fillStyle = "#FDBA74";
    ctx.fillRect(bx + 5, by - 3, 10, 2);
    ctx.fillStyle = "#FB7185";
    ctx.fillRect(bx + 7, by - 2, 6, 1);
  }

  // 8. 貓咪落地柔和陰影；跳起來時縮小
  const sw = st.shadowW * (1 - st.lift / 40);
  const sx = Math.round(st.catX + st.shadowDx - sw / 2);
  const sy = st.groundY - 1;
  ctx.fillStyle = st.dark ? "rgba(0,0,0,0.34)" : "rgba(70,45,30,0.18)";
  ctx.fillRect(sx + 2, sy - 1, Math.round(sw) - 4, 1);
  ctx.fillRect(sx, sy, Math.round(sw), 2);
  ctx.fillRect(sx + 2, sy + 2, Math.round(sw) - 4, 1);

  // 9. 貓咪與配件
  drawCat(ctx, st);

  // 像素陶瓷貓碗（左側，正面小魚標誌），擺在貓的前方；前緣露出的罐頭會越吃越少
  if (st.bowlFilled) {
    const w = Math.round(16 * (1 - st.eaten * 0.75) / 2) * 2;
    ctx.fillStyle = "#F97316";
    ctx.fillRect(bx + 10 - w / 2, by - 1, w, 1);
    ctx.fillStyle = "#FDBA74";
    ctx.fillRect(bx + 12 - w / 2, by - 2, w - 4, 1);
  }
  ctx.fillStyle = "#261C2C";
  ctx.fillRect(bx - 1, by, 22, 10);
  ctx.fillStyle = "#38BDF8";
  ctx.fillRect(bx, by + 1, 20, 8);
  ctx.fillStyle = "#7DD3FC";
  ctx.fillRect(bx + 1, by + 1, 18, 2);
  ctx.fillStyle = "#0284C7";
  ctx.fillRect(bx, by + 7, 20, 2);
  ctx.fillStyle = "#E0F2FE";
  ctx.fillRect(bx + 7, by + 4, 5, 2);
  ctx.fillRect(bx + 12, by + 3, 2, 4);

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
