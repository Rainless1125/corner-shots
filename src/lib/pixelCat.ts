/**
 * 「療癒貓咪」像素風繪製引擎、花色／配件定義、台詞與純工具函式。
 *
 * 全部以純資料與 Canvas 2D 像素方格繪製（零外部圖片與網路資源），
 * 確保單檔免安裝體積精簡且在深淺主題下皆有銳利可愛的像素風格。
 */

export type CoatId = "orange" | "calico" | "tuxedo" | "tabby" | "white" | "black";
export type AccessoryId = "none" | "bell" | "bow" | "scarf" | "glasses" | "crown";
export type CatPose =
  | "stand1"
  | "stand2"
  | "blink"
  | "walk1"
  | "walk2"
  | "happy1"
  | "happy2"
  | "eat1"
  | "eat2"
  | "play1"
  | "play2"
  | "sleep1"
  | "sleep2";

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

export const SPRITE_W = 20;
export const SPRITE_H = 18;

export const COAT_PALETTES: readonly CoatPalette[] = [
  {
    id: "orange",
    label: "橘貓",
    swatch: "#F59E42",
    outline: "#2B1E2A",
    base: "#F59E42",
    shadow: "#D97724",
    light: "#FFF1D6",
    patch: "#D46A1B",
    patch2: "#E07D28",
    pink: "#F994A6",
    eye: "#2B222C",
    white: "#FFFFFF",
  },
  {
    id: "calico",
    label: "三花",
    swatch: "#F4A261",
    outline: "#2A212C",
    base: "#FBF8F3",
    shadow: "#E2DACD",
    light: "#FFFFFF",
    patch: "#F08C3A",
    patch2: "#4B4854",
    pink: "#F898AA",
    eye: "#2B222C",
    white: "#FFFFFF",
  },
  {
    id: "tuxedo",
    label: "賓士",
    swatch: "#3B3E4F",
    outline: "#191A22",
    base: "#383B4B",
    shadow: "#262836",
    light: "#F6F8FC",
    patch: "#2C2E3C",
    patch2: "#2C2E3C",
    pink: "#F695A8",
    eye: "#FBBF24",
    white: "#FFFFFF",
  },
  {
    id: "tabby",
    label: "虎斑",
    swatch: "#9BA3B4",
    outline: "#232630",
    base: "#A8B0C0",
    shadow: "#81899B",
    light: "#EFF2F8",
    patch: "#565E70",
    patch2: "#677084",
    pink: "#F599AB",
    eye: "#22C55E",
    white: "#FFFFFF",
  },
  {
    id: "white",
    label: "白貓",
    swatch: "#F2F5FA",
    outline: "#2E3342",
    base: "#F7F9FC",
    shadow: "#D8E0EE",
    light: "#FFFFFF",
    patch: "#E8EEF7",
    patch2: "#E8EEF7",
    pink: "#FFA1B5",
    eye: "#38BDF8",
    white: "#FFFFFF",
  },
  {
    id: "black",
    label: "黑貓",
    swatch: "#2B2C38",
    outline: "#121218",
    base: "#2E303E",
    shadow: "#1E1F2A",
    light: "#434659",
    patch: "#232531",
    patch2: "#232531",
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

/** 20x18 像素貓咪精靈圖（每行固定 20 字元，頭在左中、尾巴在右側，面向右） */
export const CAT_SPRITES: Record<CatPose, readonly string[]> = {
  stand1: [
    "....................",
    "....oo......oo......",
    "...obbo....obbo.....",
    "...obkooooobko......",
    "..obbbpbbbbqbbbo....",
    "..obbbbbbbbbbbbo....",
    "..obbwebbbbwebbo....",
    "..obkeebkkbeekbo....",
    "..obbbllllllbbbo..oo",
    "...oobbbllbbboo..opo",
    "....obbbllbbbbo..obo",
    "...obppblbbbpbo..obo",
    "...obbbllllbbbo.oboo",
    "...obqbllllbbboobbo.",
    "...osbbllllbbbssbo..",
    "....olloo..oollo....",
    "....oooo....oooo....",
    "....................",
  ],
  stand2: [
    "....................",
    "....oo......oo......",
    "...obbo....obbo.....",
    "...obkooooobko......",
    "..obbbpbbbbqbbbo....",
    "..obbbbbbbbbbbbo....",
    "..obbwebbbbwebbo....",
    "..obkeebkkbeekbo.oo.",
    "..obbbllllllbbboopo.",
    "...oobbbllbbboo.obo.",
    "....obbbllbbbbo.obo.",
    "...obppblbbbpbo..obo",
    "...obbbllllbbbo.oboo",
    "...obqbllllbbboobbo.",
    "...osbbllllbbbssbo..",
    "....olloo..oollo....",
    "....oooo....oooo....",
    "....................",
  ],
  blink: [
    "....................",
    "....oo......oo......",
    "...obbo....obbo.....",
    "...obkooooobko......",
    "..obbbpbbbbqbbbo....",
    "..obbbbbbbbbbbbo....",
    "..obbbbbbbbbbbbo....",
    "..obkoobkkbookbo....",
    "..obbbllllllbbbo..oo",
    "...oobbbllbbboo..opo",
    "....obbbllbbbbo..obo",
    "...obppblbbbpbo..obo",
    "...obbbllllbbbo.oboo",
    "...obqbllllbbboobbo.",
    "...osbbllllbbbssbo..",
    "....olloo..oollo....",
    "....oooo....oooo....",
    "....................",
  ],
  walk1: [
    "....................",
    "....oo......oo......",
    "...obbo....obbo.....",
    "...obkooooobko......",
    "..obbbpbbbbqbbbo....",
    "..obbbbbbbbbbbbo....",
    "..obbwebbbbwebbo....",
    "..obkeebkkbeekbo....",
    "..obbbllllllbbbo.oo.",
    "...oobbbllbbboo.opo.",
    "....obbbllbbbbo.obo.",
    "...obppblbbbpbo..obo",
    "...obbbllllbbbo.oboo",
    "...obqbllllbbboobbo.",
    "...osbbllllbbbssbo..",
    "...olloo....oollo...",
    "...oooo......oooo...",
    "....................",
  ],
  walk2: [
    "....oo......oo......",
    "...obbo....obbo.....",
    "...obkooooobko......",
    "..obbbpbbbbqbbbo....",
    "..obbbbbbbbbbbbo....",
    "..obbwebbbbwebbo....",
    "..obkeebkkbeekbo....",
    "..obbbllllllbbbo..oo",
    "...oobbbllbbboo..opo",
    "....obbbllbbbbo..obo",
    "...obppblbbbpbo..obo",
    "...obbbllllbbbo.oboo",
    "...obqbllllbbboobbo.",
    "...osbbllllbbbssbo..",
    ".....ollo..ollo.....",
    ".....oooo..oooo.....",
    "....................",
    "....................",
  ],
  happy1: [
    "....oo......oo......",
    "...obbo....obbo.....",
    "...obkooooobko......",
    "..obbbpbbbbqbbbo....",
    "..obbbbbbbbbbbbo....",
    "..obboobbbboobbo....",
    "..obkobbkkbbokbo.oo.",
    "..obbbllllllbbboopo.",
    "...oobbbllbbboo.obo.",
    "..ooolbbllbbboooobo.",
    "..olobppblbbbpboobo.",
    "...oobbbllllbbbooboo",
    "...obqbllllbbboobbo.",
    "...osbbllllbbbssbo..",
    "....olloo..oollo....",
    "....oooo....oooo....",
    "....................",
    "....................",
  ],
  happy2: [
    "....................",
    "....oo......oo......",
    "...obbo....obbo.....",
    "...obkooooobko......",
    "..obbbpbbbbqbbbo....",
    "..obbbbbbbbbbbbo....",
    "..obboobbbboobbo....",
    "..obkobbkkbbokbo..oo",
    "..obbbllllllbbbo.opo",
    "...oobbbllbbboo..obo",
    "....obbbllbbbbo..obo",
    "...obppblbbbpbo..obo",
    "...obbbllllbbbo.oboo",
    "...obqbllllbbboobbo.",
    "...osbbllllbbbssbo..",
    "....olloo..oollo....",
    "....oooo....oooo....",
    "....................",
  ],
  eat1: [
    "....................",
    "....................",
    "....................",
    "....oo......oo......",
    "...obbo....obbo.....",
    "...obkooooobko......",
    "..obbbpbbbbqbbbo....",
    "..obbbbbbbbbbbbo....",
    "..obboobbbboobbo..oo",
    "..obkobbkkbbokbo.opo",
    "..obbbllkkllbbbo.obo",
    "...oobbbllbbboo..obo",
    "...obppblbbbpbo.oboo",
    "...obqbllllbbboobbo.",
    "...osbbllllbbbssbo..",
    "....olloo..oollo....",
    "....oooo....oooo....",
    "....................",
  ],
  eat2: [
    "....................",
    "....................",
    "....oo......oo......",
    "...obbo....obbo.....",
    "...obkooooobko......",
    "..obbbpbbbbqbbbo....",
    "..obbbbbbbbbbbbo....",
    "..obboobbbboobbo.oo.",
    "..obkobbkkbbokboopo.",
    "..obbbllllllbbboobo.",
    "...oobbbllbbboo..obo",
    "...obppblbbbpbo..obo",
    "...obbbllllbbbo.oboo",
    "...obqbllllbbboobbo.",
    "...osbbllllbbbssbo..",
    "....olloo..oollo....",
    "....oooo....oooo....",
    "....................",
  ],
  play1: [
    "....oo......oo......",
    "...obbo....obbo.....",
    "...obkooooobko......",
    "..obbbpbbbbqbbbo....",
    "..obbbbbbbbbbbbo....",
    "..obbwebbbbwebbo....",
    "..obkeebkkbeekbo....",
    "..obbbllllllbbbo.oo.",
    "...oobbbllbbboooopo.",
    ".oo.obbbllbbbbo.obo.",
    "olloobppblbbbpboobo.",
    ".oooobbbllllbbbooboo",
    "...obqbllllbbboobbo.",
    "...osbbllllbbbssbo..",
    ".....ollo..oollo....",
    ".....oooo...oooo....",
    "....................",
    "....................",
  ],
  play2: [
    "....................",
    "....oo......oo......",
    "...obbo....obbo.....",
    "...obkooooobko......",
    "..obbbpbbbbqbbbo....",
    "..obbbbbbbbbbbbo....",
    "..obbwebbbbwebbo..oo",
    "..obkeebkkbeekbo.opo",
    "..obbbllllllbbbo.obo",
    "...oobbbllbbboo..obo",
    "....obbbllbbbbo.oobo",
    "...obppblbbbpboollo.",
    "...obbbllllbbbooooo.",
    "...obqbllllbbboobbo.",
    "...osbbllllbbbssbo..",
    "....olloo....oollo..",
    "....oooo......oooo..",
    "....................",
  ],
  sleep1: [
    "....................",
    "....................",
    "....................",
    "....................",
    "....................",
    "....................",
    "....oo......oo......",
    "...obbo....obbo.....",
    "...obkooooobko......",
    "..obbbpbbbbqbbbooo..",
    "..obbbbbbbbbbbbppbo.",
    "..obboobbbboobbbbbo.",
    "..obkobbkkbbokbqbbo.",
    "..obbbllllllbbbbsoo.",
    "..oosbbbbbbbbbssso..",
    "...oooooooooooooo...",
    "....................",
    "....................",
  ],
  sleep2: [
    "....................",
    "....................",
    "....................",
    "....................",
    "....................",
    "....................",
    "....................",
    "....oo......oo......",
    "...obbo....obbo.....",
    "...obkooooobko......",
    "..obbbpbbbbqbbbooo..",
    "..obbbbbbbbbbbbppbo.",
    "..obboobbbboobbbbbo.",
    "..obkobbkkbbokbqbbo.",
    "..obbbllllllbbbbsoo.",
    "..oosbbbbbbbbbssso..",
    "...oooooooooooooo...",
    "....................",
  ],
};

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

export type DialogueKind = "pet" | "feed" | "play" | "wake" | "levelup" | "reward" | "idle" | "hungry";

const DIALOGUES: Record<DialogueKind, readonly string[]> = {
  pet: [
    "呼嚕呼嚕～好舒服喵！",
    "蹭蹭你～工作辛苦了喵！",
    "再多摸兩下嘛～",
    "給你充個電，繼續加油喵！",
    "喵嗚～手手好溫暖～",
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
  catX: number; // logical pixel X (0..180)
  catY: number; // logical pixel Y baseline (default ~64)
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

/** 畫布邏輯像素解析度（128×64，以整數倍 3x 呈現在 384×192，每格皆為銳利大像素） */
export const ROOM_W = 128;
export const ROOM_H = 64;
export const FLOOR_Y = 44;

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
  const put = (col: number, row: number, color: string) => {
    const dx = flipX ? SPRITE_W - 1 - col : col;
    ctx.fillStyle = color;
    ctx.fillRect(rx + dx, ry + row, 1, 1);
  };

  // 不同姿勢的頭部垂直位移
  const dy =
    pose === "sleep1"
      ? 5
      : pose === "sleep2"
        ? 6
        : pose === "eat1"
          ? 2
          : pose === "eat2"
            ? 1
            : pose === "walk2" || pose === "happy1" || pose === "play1"
              ? -1
              : 0;

  if (acc === "crown") {
    const cr = 1 + dy;
    const gold = "#FACC15";
    const shade = "#CA8A04";
    const gem = "#EF4444";
    put(6, cr - 1, gold);
    put(8, cr - 1, gold);
    put(9, cr - 1, gold);
    put(11, cr - 1, gold);
    for (let c = 6; c <= 11; c++) put(c, cr, gold);
    for (let c = 6; c <= 11; c++) put(c, cr + 1, shade);
    put(8, cr, gem);
    put(9, cr, gem);
    return;
  }

  if (acc === "glasses") {
    const gr = 6 + dy;
    const frame = "#111827";
    const lens = "#1E293B";
    const glare = "#93C5FD";
    for (let c = 4; c <= 13; c++) put(c, gr, frame);
    put(4, gr + 1, frame);
    put(5, gr + 1, glare);
    put(6, gr + 1, lens);
    put(7, gr + 1, frame);
    put(10, gr + 1, frame);
    put(11, gr + 1, glare);
    put(12, gr + 1, lens);
    put(13, gr + 1, frame);
    return;
  }

  if (pose === "sleep1" || pose === "sleep2") return;

  if (acc === "bell") {
    const nr = 9 + dy;
    for (let c = 5; c <= 12; c++) put(c, nr, "#EF4444");
    put(8, nr + 1, "#FACC15");
    put(9, nr + 1, "#FACC15");
    put(8, nr + 2, "#CA8A04");
    put(9, nr + 2, "#FDE047");
    return;
  }

  if (acc === "bow") {
    const nr = 9 + dy;
    const red = "#E11D48";
    const bright = "#FB7185";
    put(6, nr, red);
    put(7, nr, bright);
    put(8, nr, "#9F1239");
    put(9, nr, "#9F1239");
    put(10, nr, bright);
    put(11, nr, red);
    put(6, nr + 1, red);
    put(7, nr + 1, red);
    put(10, nr + 1, red);
    put(11, nr + 1, red);
    return;
  }

  if (acc === "scarf") {
    const nr = 9 + dy;
    for (let c = 4; c <= 13; c++) {
      put(c, nr, c % 2 === 0 ? "#EF4444" : "#FEF2F2");
      put(c, nr + 1, c % 2 === 0 ? "#DC2626" : "#FCA5A5");
    }
    put(11, nr + 2, "#EF4444");
    put(12, nr + 2, "#FEF2F2");
    put(11, nr + 3, "#DC2626");
    put(12, nr + 3, "#EF4444");
  }
}

function drawMiniHeart(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
  const rx = Math.round(x);
  const ry = Math.round(y);
  ctx.fillStyle = color;
  ctx.fillRect(rx - 2, ry - 1, 2, 2);
  ctx.fillRect(rx + 1, ry - 1, 2, 2);
  ctx.fillRect(rx - 1, ry, 3, 2);
  ctx.fillRect(rx, ry + 2, 1, 1);
}

function drawMiniStar(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
  const rx = Math.round(x);
  const ry = Math.round(y);
  ctx.fillStyle = color;
  ctx.fillRect(rx, ry - 2, 1, 5);
  ctx.fillRect(rx - 2, ry, 5, 1);
}

function drawMiniZ(ctx: CanvasRenderingContext2D, x: number, y: number, color: string) {
  const rx = Math.round(x);
  const ry = Math.round(y);
  ctx.fillStyle = color;
  ctx.fillRect(rx, ry, 4, 1);
  ctx.fillRect(rx + 2, ry + 1, 1, 1);
  ctx.fillRect(rx + 1, ry + 2, 1, 1);
  ctx.fillRect(rx, ry + 3, 4, 1);
}

/** 繪製整個溫馨像素貓咪房間與動態貓咪 */
export function renderCatRoom(ctx: CanvasRenderingContext2D, st: RoomRenderState) {
  ctx.imageSmoothingEnabled = false;
  const phase = timeOfDayPhase(st.hour);

  // 1. 牆壁與溫馨條紋壁紙
  const wallBg = st.dark ? "#202330" : "#F3EDE2";
  const wallStripe = st.dark ? "#252938" : "#ECE4D5";
  const trimColor = st.dark ? "#353B4E" : "#D8CCB9";
  ctx.fillStyle = wallBg;
  ctx.fillRect(0, 0, ROOM_W, FLOOR_Y);
  ctx.fillStyle = wallStripe;
  for (let x = 0; x < ROOM_W; x += 8) {
    ctx.fillRect(x, 0, 2, FLOOR_Y);
  }
  ctx.fillStyle = trimColor;
  ctx.fillRect(0, FLOOR_Y - 2, ROOM_W, 2);

  // 2. 像素窗戶（依真實時間切換早／午／夕陽／星空）
  const wx = 86;
  const wy = 6;
  const ww = 30;
  const wh = 22;
  ctx.fillStyle = st.dark ? "#3C4256" : "#BFA88B";
  ctx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
  const sky =
    phase === "morning"
      ? "#93C5FD"
      : phase === "day"
        ? "#60A5FA"
        : phase === "sunset"
          ? "#F59E6C"
          : "#17203A";
  ctx.fillStyle = sky;
  ctx.fillRect(wx, wy, ww, wh);
  if (phase === "night") {
    ctx.fillStyle = "#FEF08A";
    ctx.fillRect(wx + 20, wy + 4, 4, 4);
    ctx.fillStyle = sky;
    ctx.fillRect(wx + 22, wy + 4, 2, 2);
    ctx.fillStyle = st.frameTick % 40 < 20 ? "#FFFBEB" : "#94A3B8";
    ctx.fillRect(wx + 4, wy + 4, 1, 1);
    ctx.fillRect(wx + 11, wy + 8, 1, 1);
    ctx.fillRect(wx + 8, wy + 15, 1, 1);
    ctx.fillRect(wx + 24, wy + 15, 1, 1);
  } else {
    ctx.fillStyle = phase === "sunset" ? "#FDE047" : "#FEF9C3";
    ctx.fillRect(wx + 21, wy + 3, 4, 4);
    ctx.fillStyle = phase === "sunset" ? "#FDE68A" : "#FFFFFF";
    const drift = Math.floor((st.frameTick / 35) % 10);
    ctx.fillRect(wx + 3 + drift, wy + 6, 7, 2);
    ctx.fillRect(wx + 5 + drift, wy + 5, 3, 1);
  }
  ctx.fillStyle = st.dark ? "#4B526A" : "#D6C3A5";
  ctx.fillRect(wx + ww / 2 - 1, wy, 2, wh);
  ctx.fillRect(wx, wy + wh / 2 - 1, ww, 2);
  ctx.fillRect(wx - 3, wy + wh + 2, ww + 6, 2);
  // 窗台像素小多肉盆栽
  ctx.fillStyle = "#C26D4A";
  ctx.fillRect(wx + 3, wy + wh - 2, 5, 4);
  ctx.fillStyle = "#4ADE80";
  ctx.fillRect(wx + 3, wy + wh - 5, 5, 3);
  ctx.fillRect(wx + 4, wy + wh - 6, 3, 1);

  // 3. 左側像素小魚掛畫
  ctx.fillStyle = st.dark ? "#383D52" : "#C8B192";
  ctx.fillRect(10, 12, 20, 13);
  ctx.fillStyle = st.dark ? "#2A2E3F" : "#FAF5EB";
  ctx.fillRect(12, 14, 16, 9);
  ctx.fillStyle = "#38BDF8";
  ctx.fillRect(15, 17, 6, 3);
  ctx.fillRect(17, 16, 2, 5);
  ctx.fillRect(22, 16, 2, 5);
  ctx.fillStyle = st.dark ? "#1E293B" : "#0F172A";
  ctx.fillRect(16, 17, 1, 1);

  // 4. 木紋地板
  ctx.fillStyle = st.dark ? "#2A242B" : "#DFC7A7";
  ctx.fillRect(0, FLOOR_Y, ROOM_W, ROOM_H - FLOOR_Y);
  ctx.fillStyle = st.dark ? "#221D23" : "#D1B590";
  for (let y = FLOOR_Y + 5; y < ROOM_H; y += 5) {
    ctx.fillRect(0, y, ROOM_W, 1);
  }
  for (let x = 14; x < ROOM_W; x += 28) {
    ctx.fillRect(x, FLOOR_Y, 1, 5);
    ctx.fillRect(x + 14, FLOOR_Y + 5, 1, 5);
    ctx.fillRect(x + 6, FLOOR_Y + 10, 1, 5);
  }

  // 5. 溫馨編織地墊
  const rugX = 32;
  const rugY = FLOOR_Y + 4;
  const rugW = 68;
  const rugH = 13;
  ctx.fillStyle = st.dark ? "#3B3147" : "#E8B9A6";
  ctx.fillRect(rugX, rugY, rugW, rugH);
  ctx.fillStyle = st.dark ? "#4F4060" : "#F3D3C4";
  ctx.fillRect(rugX + 2, rugY + 2, rugW - 4, rugH - 4);
  ctx.fillStyle = st.dark ? "#6A5380" : "#E2A48E";
  ctx.fillRect(rugX + 4, rugY + 3, rugW - 8, 1);
  ctx.fillRect(rugX + 4, rugY + rugH - 4, rugW - 8, 1);

  // 6. 像素貓碗（放在地墊左側）
  const bx = 9;
  const by = FLOOR_Y + 9;
  ctx.fillStyle = "#261C2C";
  ctx.fillRect(bx - 1, by + 1, 14, 6);
  ctx.fillStyle = "#38BDF8";
  ctx.fillRect(bx, by + 2, 12, 4);
  ctx.fillStyle = "#7DD3FC";
  ctx.fillRect(bx + 1, by + 2, 10, 1);
  if (st.bowlFilled) {
    ctx.fillStyle = "#F97316";
    ctx.fillRect(bx + 2, by, 8, 2);
    ctx.fillStyle = "#FDBA74";
    ctx.fillRect(bx + 3, by - 1, 6, 1);
    ctx.fillStyle = "#FB7185";
    ctx.fillRect(bx + 4, by, 3, 1);
  } else {
    ctx.fillStyle = "#1E293B";
    ctx.fillRect(bx + 2, by + 1, 8, 1);
  }

  // 7. 貓咪落地陰影（CAT_SPRITES 預設頭在左、尾在右，所以 facingLeft=true 時不翻轉，向右時水平翻轉）
  const palette = getCoatPalette(st.coat);
  const sprite = CAT_SPRITES[st.pose];
  const flipX = !st.facingLeft;
  const shadowW = st.pose === "sleep1" || st.pose === "sleep2" ? 15 : 13;
  ctx.fillStyle = st.dark ? "rgba(0,0,0,0.34)" : "rgba(70,45,30,0.18)";
  ctx.fillRect(Math.round(st.catX + (SPRITE_W - shadowW) / 2), Math.round(st.catY + SPRITE_H - 2), shadowW, 2);

  // 8. 繪製貓咪與配件
  drawSprite(ctx, sprite, palette, st.catX, st.catY, flipX);
  drawAccessory(ctx, st.accessory, st.pose, st.catX, st.catY, flipX);

  // 9. 逗貓棒（逗貓模式開啟時跟隨滑鼠）
  if (st.teasing) {
    const tx = Math.round(st.wandX);
    const ty = Math.round(st.wandY);
    const sway = Math.round(Math.sin(st.frameTick * 0.25) * 1.5);
    ctx.strokeStyle = "#FDE68A";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(tx + 12, ty - 12);
    ctx.lineTo(tx + 2, ty - 2);
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.65)";
    ctx.beginPath();
    ctx.moveTo(tx + 2, ty - 2);
    ctx.lineTo(tx + sway, ty + 3);
    ctx.stroke();
    ctx.fillStyle = "#F43F5E";
    ctx.fillRect(tx + sway - 2, ty + 2, 4, 3);
    ctx.fillStyle = "#FB7185";
    ctx.fillRect(tx + sway - 3, ty + 3, 2, 2);
    ctx.fillStyle = "#FACC15";
    ctx.fillRect(tx + sway + 1, ty + 3, 2, 2);
  }

  // 10. 純像素粒子（愛心 / 星星 / Zzz）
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
