/**
 * 「療癒貓咪」像素風繪製引擎、30×22 圓潤四足貓咪精靈圖、溫馨房間場景與純工具函式。
 *
 * 全部以純資料與 Canvas 2D 像素方格繪製（零外部圖片與網路資源），
 * 採 144×72 邏輯畫布整數倍像素呈現，確保深淺主題下皆有細膩且銳利的復古像素美感。
 */

export type CoatId = "orange" | "calico" | "tuxedo" | "tabby" | "white" | "black";
export type AccessoryId = "none" | "bell" | "bow" | "scarf" | "glasses" | "crown";
export type CatPose =
  | "sit1"
  | "sit2"
  | "blink"
  | "walk1"
  | "walk2"
  | "walk3"
  | "walk4"
  | "walk5"
  | "walk6"
  | "happy1"
  | "happy2"
  | "eat1"
  | "eat2"
  | "play1"
  | "play2"
  | "sleep1"
  | "sleep2";

export const WALK_CYCLE: readonly CatPose[] = [
  "walk1",
  "walk2",
  "walk3",
  "walk4",
  "walk5",
  "walk6",
];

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

export const SPRITE_W = 30;
export const SPRITE_H = 22;

export const COAT_PALETTES: readonly CoatPalette[] = [
  {
    id: "orange",
    label: "橘貓",
    swatch: "#F59E42",
    outline: "#2B1D28",
    base: "#F6A448",
    shadow: "#D97926",
    light: "#FFF3DC",
    patch: "#CF681B",
    patch2: "#E17F2B",
    pink: "#FA96AA",
    eye: "#2A202B",
    white: "#FFFFFF",
  },
  {
    id: "calico",
    label: "三花",
    swatch: "#F4A261",
    outline: "#2A212C",
    base: "#FCF9F4",
    shadow: "#DFD7CA",
    light: "#FFFFFF",
    patch: "#F08C3A",
    patch2: "#4B4856",
    pink: "#F998AC",
    eye: "#2B222C",
    white: "#FFFFFF",
  },
  {
    id: "tuxedo",
    label: "賓士",
    swatch: "#3B3E4F",
    outline: "#171820",
    base: "#383B4B",
    shadow: "#242634",
    light: "#F6F8FC",
    patch: "#2B2E3C",
    patch2: "#2B2E3C",
    pink: "#F695A8",
    eye: "#FBBF24",
    white: "#FFFFFF",
  },
  {
    id: "tabby",
    label: "虎斑",
    swatch: "#9BA3B4",
    outline: "#232630",
    base: "#AAB2C2",
    shadow: "#7E8799",
    light: "#F1F4FA",
    patch: "#555E72",
    patch2: "#687287",
    pink: "#F599AB",
    eye: "#22C55E",
    white: "#FFFFFF",
  },
  {
    id: "white",
    label: "白貓",
    swatch: "#F2F5FA",
    outline: "#2E3342",
    base: "#F8FAFD",
    shadow: "#D6DFEE",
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
    outline: "#101016",
    base: "#2E303E",
    shadow: "#1D1F2A",
    light: "#43465A",
    patch: "#222430",
    patch2: "#222430",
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

/**
 * 30×22 圓潤四足像素貓咪精靈圖（每列嚴格 30 字元、共 22 列，地板線統一於第 20 列；
 * 預設面向左：頭在左、飽滿四足身軀在中、蓬鬆捲尾在右，面向右時水平翻轉）。
 *
 * 色碼說明：
 * `.` 透明 / `o` 輪廓 / `b` 主毛色 / `s` 陰影與遠側腳 / `l` 奶油白肚與白襪
 * `p` 花紋色1 / `q` 花紋色2（三花深斑） / `k` 粉耳鼻腮紅 / `e` 瞳孔 / `w` 眼神光
 */
export const CAT_SPRITES: Record<CatPose, readonly string[]> = {
  // 乖巧坐姿（飽滿梨形圓潤身形、前腳併攏端坐、雙眼嚴格對稱於第 6-7 與 11-12 欄）
  sit1: [
    "..............................",
    "..............................",
    ".....oo....oo.................",
    "....obko..okbo................",
    "....obboooobbo................",
    "...obbpbbpbbbbo..........oo...",
    "...obbbbbbbbbbbo........opbo..",
    "...obbwebbbwebbo.........obbo.",
    "...okbeebkbeebko.........obbo.",
    "....obllllllbbbo........obbo..",
    "....oobllllbbbooo.......obbo..",
    "...obbbbllbbbbbpbo.....obbo...",
    "..obbbbbllbbbbbbqbo....obbo...",
    "..obpbbbllbbbbbbpbbo..obbo....",
    "..obbbbbllbbbbbbqbbo.obbo.....",
    "..obbbbbllbbbbbbssbooobbo.....",
    "..osbbbbllbbbbbosbbbbbbbo.....",
    "...obbbbllbbbbbosbbbbbbo......",
    "...obbllllllbbboosbbbbo.......",
    "....olloooollo...oolloo.......",
    "....oooo..oooo....oooo........",
    "..............................",
  ],
  sit2: [
    "..............................",
    "..............................",
    ".....oo....oo.................",
    "....obko..okbo................",
    "....obboooobbo................",
    "...obbpbbpbbbbo...........oo..",
    "...obbbbbbbbbbbo.........opbo.",
    "...obbwebbbwebbo..........obbo",
    "...okbeebkbeebko..........obbo",
    "....obllllllbbbo.........obbo.",
    "....oobllllbbbooo.......obbo..",
    "...obbbbllbbbbbpbo.....obbo...",
    "..obbbbbllbbbbbbqbo....obbo...",
    "..obpbbbllbbbbbbpbbo..obbo....",
    "..obbbbbllbbbbbbqbbo.obbo.....",
    "..obbbbbllbbbbbbssbooobbo.....",
    "..osbbbbllbbbbbosbbbbbbbo.....",
    "...obbbbllbbbbbosbbbbbbo......",
    "...obbllllllbbboosbbbbo.......",
    "....olloooollo...oolloo.......",
    "....oooo..oooo....oooo........",
    "..............................",
  ],
  // 閉眼眨眼（雙眼與張眼完全同欄 6-7 與 11-12，乾淨對稱無多餘黑點）
  blink: [
    "..............................",
    "..............................",
    ".....oo....oo.................",
    "....obko..okbo................",
    "....obboooobbo................",
    "...obbpbbpbbbbo..........oo...",
    "...obbbbbbbbbbbo........opbo..",
    "...obbbbbbbbbbbo.........obbo.",
    "...okboobkboobko.........obbo.",
    "....obllllllbbbo........obbo..",
    "....oobllllbbbooo.......obbo..",
    "...obbbbllbbbbbpbo.....obbo...",
    "..obbbbbllbbbbbbqbo....obbo...",
    "..obpbbbllbbbbbbpbbo..obbo....",
    "..obbbbbllbbbbbbqbbo.obbo.....",
    "..obbbbbllbbbbbbssbooobbo.....",
    "..osbbbbllbbbbbosbbbbbbbo.....",
    "...obbbbllbbbbbosbbbbbbo......",
    "...obbllllllbbboosbbbbo.......",
    "....olloooollo...oolloo.......",
    "....oooo..oooo....oooo........",
    "..............................",
  ],

  // 圓潤胖貓四足自然步行循環（6 格落地步態：飽滿 7px 厚圓弧軀幹＋短萌 2px 肉球腳掌，
  // 支撐腳全程穩踩第 20 列地板、擺盪腳收抬 1-2px 前伸，walk2/walk5 身體微升 1px 不懸空）
  walk1: [
    "..............................",
    "..............................",
    "..............................",
    "....oo....oo..................",
    "...obko..okbo..............oo.",
    "...obboooobbo.............opbo",
    "..obbpbbpbbbbo.............obo",
    "..obbbbbbbbbbbo...........obbo",
    "..obwebbbwebbbo..........obbo.",
    "..obeebkbeebkbooooooooo.obbo..",
    "...obllllbbbboobpbbqbbboobo...",
    "....oobllbbbbbbbpbbqbbbbbbo...",
    "....obbbbllbbbbbbbpbbbbbbbbo..",
    "....obbbbbllbbbbbbbqbbbbbbbo..",
    "....obbbbbbllllbbbbbpbbbbbbo..",
    "....obbbbbbllllbbbbbbssssbbo..",
    "....obbbbbbllllbbbbbbbsbbbbo..",
    "....obbbbosoooooossbbbbbbbo...",
    "...obbo..oslo....osso.obllo...",
    "...ollo..oooo....oslo..oooo...",
    "...oooo..........oooo.........",
    "..............................",
  ],
  walk2: [
    "..............................",
    "..............................",
    "....oo....oo..................",
    "...obko..okbo..............oo.",
    "...obboooobbo.............opbo",
    "..obbpbbpbbbbo.............obo",
    "..obbbbbbbbbbbo...........obbo",
    "..obwebbbwebbbo..........obbo.",
    "..obeebkbeebkbooooooooo.obbo..",
    "...obllllbbbboobpbbqbbboobo...",
    "....oobllbbbbbbbpbbqbbbbbbo...",
    "....obbbbllbbbbbbbpbbbbbbbbo..",
    "....obbbbbllbbbbbbbqbbbbbbbo..",
    "....obbbbbbllllbbbbbpbbbbbbo..",
    "....obbbbbbllllbbbbbbssssbbo..",
    ".....obbbbbllllbbbbbbbsbbbo...",
    ".....obbbbooooooooossbbbbbo...",
    ".....obbboslo.....ossobllo....",
    ".....obbooooo.....ossooooo....",
    ".....ollo.........oslo........",
    ".....oooo.........oooo........",
    "..............................",
  ],
  walk3: [
    "..............................",
    "..............................",
    "..............................",
    "....oo....oo..................",
    "...obko..okbo.............oo..",
    "...obboooobbo............opbo.",
    "..obbpbbpbbbbo............obo.",
    "..obbbbbbbbbbbo..........obbo.",
    "..obwebbbwebbbo.........obbo..",
    "..obeebkbeebkboooooooo.obbo...",
    "...obllllbbbboobpbbqbbboobo...",
    "....oobllbbbbbbbpbbqbbbbbbo...",
    "....obbbbllbbbbbbbpbbbbbbbbo..",
    "....obbbbbllbbbbbbbqbbbbbbbo..",
    "....obbbbbbllllbbbbbpbbbbbbo..",
    "....obbbbbbllllbbbbbbssssbbo..",
    "....obbbbbbllllbbbbbbbsbbbbo..",
    "....ossoobbboooooobbbbossoo...",
    "...oslo..obbo.....oblloosso...",
    "...oooo..ollo.....oooo.oslo...",
    ".........oooo..........oooo...",
    "..............................",
  ],
  walk4: [
    "..............................",
    "..............................",
    "..............................",
    "....oo....oo..................",
    "...obko..okbo.............oo..",
    "...obboooobbo............opbo.",
    "..obbpbbpbbbbo............obo.",
    "..obbbbbbbbbbbo..........obbo.",
    "..obwebbbwebbbo.........obbo..",
    "..obeebkbeebkboooooooo.obbo...",
    "...obllllbbbboobpbbqbbboobo...",
    "....oobllbbbbbbbpbbqbbbbbbo...",
    "....obbbbllbbbbbbbpbbbbbbbbo..",
    "....obbbbbllbbbbbbbqbbbbbbbo..",
    "....obbbbbbllllbbbbbpbbbbbbo..",
    "....obbbbbbllllbbbbbbssssbbo..",
    "....obbbbbbllllbbbbbbbsbbbbo..",
    "....ossoobbboooooobbbbossoo...",
    "...osso..obllo....obbo.oslo...",
    "...oslo...oooo....ollo.oooo...",
    "...oooo...........oooo........",
    "..............................",
  ],
  walk5: [
    "..............................",
    "..............................",
    "....oo....oo..................",
    "...obko..okbo............oo...",
    "...obboooobbo...........opbo..",
    "..obbpbbpbbbbo...........obo..",
    "..obbbbbbbbbbbo.........obbo..",
    "..obwebbbwebbbo.........obbo..",
    "..obeebkbeebkboooooooo.obbo...",
    "...obllllbbbboobpbbqbbboobo...",
    "....oobllbbbbbbbpbbqbbbbbbo...",
    "....obbbbllbbbbbbbpbbbbbbbbo..",
    "....obbbbbllbbbbbbbqbbbbbbbo..",
    "....obbbbbbllllbbbbbpbbbbbbo..",
    "....obbbbbbllllbbbbbbssssbbo..",
    ".....obbbbbllllbbbbbbbsbbbo...",
    ".....ossoooooooooobbbbssoo....",
    ".....ossobllo.....obboslo.....",
    ".....ossooooo.....obboooo.....",
    ".....oslo.........ollo........",
    ".....oooo.........oooo........",
    "..............................",
  ],
  walk6: [
    "..............................",
    "..............................",
    "..............................",
    "....oo....oo..................",
    "...obko..okbo.............oo..",
    "...obboooobbo............opbo.",
    "..obbpbbpbbbbo............obo.",
    "..obbbbbbbbbbbo..........obbo.",
    "..obwebbbwebbbo..........obbo.",
    "..obeebkbeebkbooooooooo.obbo..",
    "...obllllbbbboobpbbqbbboobo...",
    "....oobllbbbbbbbpbbqbbbbbbo...",
    "....obbbbllbbbbbbbpbbbbbbbbo..",
    "....obbbbbllbbbbbbbqbbbbbbbo..",
    "....obbbbbbllllbbbbbpbbbbbbo..",
    "....obbbbbbllllbbbbbbssssbbo..",
    "....obbbbbbllllbbbbbbbsbbbbo..",
    "....obbbossoooooooossobbbbo...",
    "...obllo.osso.....oslo.obbo...",
    "...oooo..oslo.....oooo.ollo...",
    ".........oooo..........oooo...",
    "..............................",
  ],

  // 開心蹭蹭／摸摸頭（雙眼嚴格對稱，移除左眼下方多餘黑點，搭配蓬鬆問號尾）
  happy1: [
    "..............................",
    ".....oo....oo.................",
    "....obko..okbo................",
    "....obboooobbo..........ooo...",
    "...obbpbbpbbbbo........opbbo..",
    "...obbbbbbbbbbbo.......ob.bo..",
    "...obboobbboobbo.........obbo.",
    "...okkbbbkbbbkko.........obbo.",
    "....obllllllbbbo........obbo..",
    "....oobllllbbbooo.......obbo..",
    "...obbbbllbbbbbpbo.....obbo...",
    "..obbbbbllbbbbbbqbo....obbo...",
    "..obpbbbllbbbbbbpbbo..obbo....",
    "..obbbbbllbbbbbbqbbo.obbo.....",
    "..obbbbbllbbbbbbssbooobbo.....",
    "..osbbbbllbbbbbosbbbbbbbo.....",
    "...obbbbllbbbbbosbbbbbbo......",
    "...obbllllllbbboosbbbbo.......",
    "....olloooollo...oolloo.......",
    "....oooo..oooo....oooo........",
    "..............................",
    "..............................",
  ],
  happy2: [
    "..............................",
    "..............................",
    ".....oo....oo.................",
    "....obko..okbo..........ooo...",
    "....obboooobbo.........opbbo..",
    "...obbpbbpbbbbo........ob.bo..",
    "...obbbbbbbbbbbo.........obbo.",
    "...obboobbboobbo.........obbo.",
    "...okkbbbkbbbkko.........obbo.",
    "....obllllllbbbo........obbo..",
    "....oobllllbbbooo.......obbo..",
    "...obbbbllbbbbbpbo.....obbo...",
    "..obbbbbllbbbbbbqbo....obbo...",
    "..obpbbbllbbbbbbpbbo..obbo....",
    "..obbbbbllbbbbbbqbbooobbo.....",
    "..obbbbbllbbbbbbssbbbbbo......",
    "..osbbbbllbbbbbosbbbbbbo......",
    "...obbbbllbbbbbosbbbbbo.......",
    "...obbllllllbbboosbbbo........",
    "....olloooollo...oolloo.......",
    "....oooo..oooo....oooo........",
    "..............................",
  ],

  // 四足低頭大口吃罐頭（圓滾滾厚背、順暢肩胸銜接、雙眼乾淨對稱）
  eat1: [
    "..............................",
    "..............................",
    "..............................",
    "..............................",
    "..............................",
    ".........................oo...",
    "........................opbo..",
    "...oo....oo..............obo..",
    "..obko..okbo....ooooooooobbo..",
    "..obboooobboo..obbpbbqbbbboo..",
    ".obbpbbpbbbboobbbbbpbqbbbbbbo.",
    ".obbbbbbbbbbbbbbbbbbbpbbbbbbbo",
    ".obboobbboobbbbbbbbbbbqbbbbbbo",
    ".okkbbbkbbbkksbbbbllllbbssssbo",
    "..obllkkllbbbbbbbbllllbbbbbbbo",
    "...oobbbbbbbbbbbbbllllbbbbbbbo",
    ".....obbbbbbbbbbbbooooobbbbbbo",
    "......obbo.osso...obbo...obbo.",
    "......obbo.osso...obbo...obbo.",
    "......ollo.oslo...ollo...ollo.",
    "......oooo.oooo...oooo...oooo.",
    "..............................",
  ],
  eat2: [
    "..............................",
    "..............................",
    "..............................",
    "..............................",
    "..........................oo..",
    ".........................opbo.",
    "...oo....oo...............obo.",
    "..obko..okbo....oooooooooobbo.",
    "..obboooobboo..obbpbbqbbbboo..",
    ".obbpbbpbbbboobbbbbpbqbbbbbbo.",
    ".obbbbbbbbbbbbbbbbbbbpbbbbbbbo",
    ".obboobbboobbbbbbbbbbbqbbbbbbo",
    ".okkbbbkbbbkksbbbbllllbbssssbo",
    "..obllllllbbbbbbbbllllbbbbbbbo",
    "...oobbbbbbbbbbbbbllllbbbbbbbo",
    ".....obbbbbbbbbbbbooooobbbbbbo",
    "......obbo.osso...obbo...obbo.",
    "......obbo.osso...obbo...obbo.",
    "......obbo.osso...obbo...obbo.",
    "......ollo.oslo...ollo...ollo.",
    "......oooo.oooo...oooo...oooo.",
    "..............................",
  ],

  // 逗貓獵捕姿勢（play1 圓滾滾伏低翹屁股預備、play2 坐挺揮出軟萌貓貓拳！）
  play1: [
    "..............................",
    "..............................",
    "..............................",
    "..........................oo..",
    ".........................opbo.",
    "..........................obo.",
    "..................oooooooobbo.",
    "................obbpbbqbbbboo.",
    "...oo....oo....obbbbpbqbbbbbbo",
    "..obko..okbo..obbbbbbbpbbbbbbo",
    "..obboooobbooobbbbbbbbqbbbbbbo",
    ".obbpbbpbbbbbbbbbbbbbbbbssssbo",
    ".obbbbbbbbbbbbbbbbllllbbbbbbbo",
    ".obwebbbwebbbboobbllllbbbbbbbo",
    ".obeebkbeebkbbo.obbbbbbbbbbbbo",
    "..obllllllbbbbbo.oobboooobbbbo",
    "...oobbbbbbbbbo.....obbo..obbo",
    "..oooollo.osso......obbo..obbo",
    "..ooooooo.osso......obbo..obbo",
    "..........oslo......ollo..ollo",
    "..........oooo......oooo..oooo",
    "..............................",
  ],
  play2: [
    "..............................",
    "..............................",
    ".....oo....oo.................",
    "....obko..okbo................",
    "....obboooobbo................",
    "...obbpbbpbbbbo..........oo...",
    "...obbbbbbbbbbbo........opbo..",
    "...obbwebbbwebbo.........obbo.",
    "...okbeebkbeebko.........obbo.",
    ".oo.obllllllbbbo........obbo..",
    "ollobbbllllbbbooo.......obbo..",
    "obbbbbbllbbbbbpbo......obbo...",
    ".ooobbbllbbbbbbqbo....obbo....",
    "...obpbbllbbbbbbpbbo.obbo.....",
    "...obbbbllbbbbbbqbbooobbo.....",
    "....osbbllbbbbbbssbbbbbo......",
    ".....ooobbbbbbbbsbbbbbo.......",
    ".......oobbbbbbo..obbo........",
    "........obbo.osso.obbo........",
    "........ollo.oslo.ollo........",
    "........oooo.oooo.oooo........",
    "..............................",
  ],

  // 圓滾滾蓬鬆貓咪甜甜圈睡覺（飽滿微起伏＋嚴格對稱閉眼）
  sleep1: [
    "..............................",
    "..............................",
    "..............................",
    "..............................",
    "..............................",
    "..............................",
    "..............................",
    "..............................",
    "..............................",
    ".....oo....oo.................",
    "....obko..okbo....oooooooo....",
    "....obboooobbo..obbpbbqbbbbo..",
    "...obbpbbpbbbboobbbbpbqbbbbbo.",
    "...obbbbbbbbbbbbbbbbbpbbbbbbbo",
    "...obboobbboobbbbbbbbbqbbbbbbo",
    "...okkbbbkbbbkksbbbbbbbbbsssbo",
    "...obllllllbbbbbbbbbssssbbbbbo",
    "...obllllllbbbbbbbbbbbbbbbbbbo",
    "...obllllllbbbbbbbbbbppbbbbbbo",
    "....oooollbbbbbbbbbbbppbbbbbo.",
    ".....ooooooooooooooooooooooo..",
    "..............................",
  ],
  sleep2: [
    "..............................",
    "..............................",
    "..............................",
    "..............................",
    "..............................",
    "..............................",
    "..............................",
    "..............................",
    "..............................",
    "..............................",
    ".....oo....oo.................",
    "....obko..okbo....oooooooo....",
    "....obboooobbo..obbpbbqbbbbo..",
    "...obbpbbpbbbboobbbbpbqbbbbbo.",
    "...obbbbbbbbbbbbbbbbbpbbbbbbbo",
    "...obboobbboobbbbbbbbbqbbbbbbo",
    "...okkbbbkbbbkksbbbbbbbbbsssbo",
    "...obllllllbbbbbbbbbssssbbbbbo",
    "...obllllllbbbbbbbbbbbbbbbbbbo",
    "....oooollbbbbbbbbbbbppbbbbbo.",
    ".....ooooooooooooooooooooooo..",
    "..............................",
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
  catX: number;
  catY: number;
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

/** 畫布邏輯像素解析度（144×72，呈現為 384×192 的高密度復古像素房間） */
export const ROOM_W = 144;
export const ROOM_H = 72;
export const FLOOR_Y = 48;

/** 每個動作的頭部錨點（對應耳朵左上角起點），讓所有配件在坐／跑／吃／撲／睡都能精準貼合 */
const HEAD_ANCHOR: Record<CatPose, { dx: number; dy: number }> = {
  sit1: { dx: 1, dy: 0 },
  sit2: { dx: 1, dy: 0 },
  blink: { dx: 1, dy: 0 },
  walk1: { dx: 0, dy: 1 },
  walk2: { dx: 0, dy: 0 },
  walk3: { dx: 0, dy: 1 },
  walk4: { dx: 0, dy: 1 },
  walk5: { dx: 0, dy: 0 },
  walk6: { dx: 0, dy: 1 },
  happy1: { dx: 1, dy: -1 },
  happy2: { dx: 1, dy: 0 },
  eat1: { dx: -1, dy: 5 },
  eat2: { dx: -1, dy: 4 },
  play1: { dx: -1, dy: 6 },
  play2: { dx: 1, dy: 0 },
  sleep1: { dx: 1, dy: 7 },
  sleep2: { dx: 1, dy: 8 },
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
  const { dx: ox, dy: oy } = HEAD_ANCHOR[pose];
  const put = (col: number, row: number, color: string) => {
    const c = col + ox;
    const r = row + oy;
    if (c < 0 || c >= SPRITE_W) return;
    const px = flipX ? SPRITE_W - 1 - c : c;
    ctx.fillStyle = color;
    ctx.fillRect(rx + px, ry + r, 1, 1);
  };

  if (acc === "crown") {
    const gold = "#FACC15";
    const shade = "#CA8A04";
    const gem = "#EF4444";
    put(6, 1, gold);
    put(8, 1, gold);
    put(10, 1, gold);
    for (let c = 6; c <= 10; c++) put(c, 2, gold);
    for (let c = 6; c <= 10; c++) put(c, 3, shade);
    put(8, 2, gem);
    return;
  }

  if (acc === "glasses") {
    const frame = "#111827";
    const lens = "#1E293B";
    const glare = "#93C5FD";
    const gx = pose.startsWith("walk") ? -1 : 0;
    for (let c = 4; c <= 12; c++) put(c + gx, 7, frame);
    put(4 + gx, 8, frame);
    put(5 + gx, 8, glare);
    put(6 + gx, 8, lens);
    put(7 + gx, 8, frame);
    put(9 + gx, 8, frame);
    put(10 + gx, 8, glare);
    put(11 + gx, 8, lens);
    put(12 + gx, 8, frame);
    return;
  }

  if (pose === "sleep1" || pose === "sleep2") return;

  if (acc === "bell") {
    for (let c = 5; c <= 11; c++) put(c, 10, "#EF4444");
    put(7, 11, "#FACC15");
    put(8, 11, "#FACC15");
    put(7, 12, "#CA8A04");
    put(8, 12, "#FDE047");
    return;
  }

  if (acc === "bow") {
    const red = "#E11D48";
    const bright = "#FB7185";
    put(5, 10, red);
    put(6, 10, bright);
    put(7, 10, "#9F1239");
    put(8, 10, "#9F1239");
    put(9, 10, bright);
    put(10, 10, red);
    put(5, 11, red);
    put(6, 11, red);
    put(9, 11, red);
    put(10, 11, red);
    return;
  }

  if (acc === "scarf") {
    for (let c = 4; c <= 12; c++) {
      put(c, 10, c % 2 === 0 ? "#EF4444" : "#FEF2F2");
      put(c, 11, c % 2 === 0 ? "#DC2626" : "#FCA5A5");
    }
    put(10, 12, "#EF4444");
    put(11, 12, "#FEF2F2");
    put(10, 13, "#DC2626");
    put(11, 13, "#EF4444");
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

/** 繪製整個溫馨像素貓咪房間與四足動態貓咪 */
export function renderCatRoom(ctx: CanvasRenderingContext2D, st: RoomRenderState) {
  ctx.imageSmoothingEnabled = false;
  const phase = timeOfDayPhase(st.hour);

  // 1. 牆壁、條紋壁紙與木質腰板
  const wallBg = st.dark ? "#1E2230" : "#F6EFE4";
  const wallStripe = st.dark ? "#232838" : "#EFE6D8";
  const wainscot = st.dark ? "#282634" : "#E5D5BE";
  const wainscotLine = st.dark ? "#333044" : "#D6C1A3";
  const trimColor = st.dark ? "#3C3A50" : "#C5AC89";

  ctx.fillStyle = wallBg;
  ctx.fillRect(0, 0, ROOM_W, FLOOR_Y);
  ctx.fillStyle = wallStripe;
  for (let x = 0; x < ROOM_W; x += 8) {
    ctx.fillRect(x, 0, 2, FLOOR_Y - 12);
  }
  // 下半部護牆木腰板
  ctx.fillStyle = wainscot;
  ctx.fillRect(0, FLOOR_Y - 12, ROOM_W, 12);
  ctx.fillStyle = wainscotLine;
  for (let x = 6; x < ROOM_W; x += 12) {
    ctx.fillRect(x, FLOOR_Y - 10, 1, 9);
  }
  ctx.fillStyle = trimColor;
  ctx.fillRect(0, FLOOR_Y - 12, ROOM_W, 1);
  ctx.fillRect(0, FLOOR_Y - 2, ROOM_W, 2);

  // 2. 像素窗戶（隨時間變換清晨／藍天／橘紅夕陽／繁星月夜）
  const wx = 98;
  const wy = 6;
  const ww = 34;
  const wh = 24;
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
    ctx.fillRect(wx + 23, wy + 4, 5, 5);
    ctx.fillStyle = sky;
    ctx.fillRect(wx + 25, wy + 4, 3, 3);
    ctx.fillStyle = st.frameTick % 44 < 22 ? "#FFFBEB" : "#94A3B8";
    ctx.fillRect(wx + 5, wy + 5, 1, 1);
    ctx.fillRect(wx + 13, wy + 9, 1, 1);
    ctx.fillRect(wx + 8, wy + 17, 1, 1);
    ctx.fillRect(wx + 27, wy + 16, 1, 1);
    ctx.fillRect(wx + 19, wy + 19, 1, 1);
  } else {
    ctx.fillStyle = phase === "sunset" ? "#FDE047" : "#FEF9C3";
    ctx.fillRect(wx + 24, wy + 4, 5, 5);
    ctx.fillStyle = phase === "sunset" ? "#FDE68A" : "#FFFFFF";
    const drift = Math.floor((st.frameTick / 38) % 10);
    ctx.fillRect(wx + 4 + drift, wy + 7, 8, 2);
    ctx.fillRect(wx + 6 + drift, wy + 6, 4, 1);
  }
  // 窗格十字框與窗台
  ctx.fillStyle = st.dark ? "#4C536E" : "#D6C3A5";
  ctx.fillRect(wx + ww / 2 - 1, wy, 2, wh);
  ctx.fillRect(wx, wy + wh / 2 - 1, ww, 2);
  ctx.fillRect(wx - 3, wy + wh + 2, ww + 6, 2);
  // 窗台小盆栽與小花
  ctx.fillStyle = "#C26D4A";
  ctx.fillRect(wx + 4, wy + wh - 2, 5, 4);
  ctx.fillStyle = "#4ADE80";
  ctx.fillRect(wx + 4, wy + wh - 5, 5, 3);
  ctx.fillRect(wx + 5, wy + wh - 6, 3, 1);
  ctx.fillStyle = "#F472B6";
  ctx.fillRect(wx + 6, wy + wh - 6, 1, 1);

  // 3. 左側像素壁掛層板（書本＋垂掛常春藤）與小魚掛畫
  // 小層板
  ctx.fillStyle = st.dark ? "#46425A" : "#BFA27E";
  ctx.fillRect(8, 24, 34, 2);
  ctx.fillStyle = st.dark ? "#333044" : "#9E8260";
  ctx.fillRect(10, 26, 2, 2);
  ctx.fillRect(38, 26, 2, 2);
  // 層板上的彩色小書本
  ctx.fillStyle = "#EF4444";
  ctx.fillRect(10, 17, 3, 7);
  ctx.fillStyle = "#38BDF8";
  ctx.fillRect(13, 18, 3, 6);
  ctx.fillStyle = "#F59E0B";
  ctx.fillRect(16, 16, 3, 8);
  ctx.fillStyle = "#A78BFA";
  ctx.fillRect(19, 19, 3, 5);
  // 垂掛小盆栽（垂下來的像素綠葉藤蔓）
  ctx.fillStyle = "#D97757";
  ctx.fillRect(32, 20, 6, 4);
  ctx.fillStyle = "#22C55E";
  ctx.fillRect(31, 18, 8, 2);
  ctx.fillRect(33, 17, 4, 1);
  ctx.fillRect(37, 22, 2, 3);
  ctx.fillRect(38, 25, 2, 3);
  ctx.fillRect(37, 28, 2, 2);
  ctx.fillStyle = "#4ADE80";
  ctx.fillRect(32, 18, 2, 1);
  ctx.fillRect(38, 26, 1, 1);

  // 小魚相框
  ctx.fillStyle = st.dark ? "#3D4258" : "#C4A882";
  ctx.fillRect(54, 10, 22, 14);
  ctx.fillStyle = st.dark ? "#262B3C" : "#FFFDF8";
  ctx.fillRect(56, 12, 18, 10);
  ctx.fillStyle = "#38BDF8";
  ctx.fillRect(60, 16, 7, 3);
  ctx.fillRect(62, 15, 3, 5);
  ctx.fillRect(68, 15, 2, 5);
  ctx.fillStyle = st.dark ? "#0F172A" : "#1E293B";
  ctx.fillRect(61, 16, 1, 1);

  // 4. 木紋地板
  ctx.fillStyle = st.dark ? "#29222A" : "#DFC5A2";
  ctx.fillRect(0, FLOOR_Y, ROOM_W, ROOM_H - FLOOR_Y);
  ctx.fillStyle = st.dark ? "#201A21" : "#D0B28B";
  for (let y = FLOOR_Y + 6; y < ROOM_H; y += 6) {
    ctx.fillRect(0, y, ROOM_W, 1);
  }
  for (let x = 14; x < ROOM_W; x += 28) {
    ctx.fillRect(x, FLOOR_Y, 1, 6);
    ctx.fillRect(x + 14, FLOOR_Y + 6, 1, 6);
    ctx.fillRect(x + 6, FLOOR_Y + 12, 1, 6);
    ctx.fillRect(x + 20, FLOOR_Y + 18, 1, 6);
  }

  // 5. 柔和斜射窗光（白天暖陽 / 夜晚微月光）
  ctx.save();
  ctx.fillStyle =
    phase === "night"
      ? "rgba(147, 197, 253, 0.07)"
      : phase === "sunset"
        ? "rgba(251, 146, 60, 0.12)"
        : "rgba(254, 243, 199, 0.16)";
  ctx.beginPath();
  ctx.moveTo(wx, wy + wh + 2);
  ctx.lineTo(wx + ww, wy + wh + 2);
  ctx.lineTo(wx + ww - 20, ROOM_H);
  ctx.lineTo(wx - 28, ROOM_H);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 6. 溫馨編織地墊與毛絨小坐墊
  const rugX = 36;
  const rugY = FLOOR_Y + 5;
  const rugW = 76;
  const rugH = 15;
  ctx.fillStyle = st.dark ? "#3D324A" : "#E8B7A3";
  ctx.fillRect(rugX, rugY, rugW, rugH);
  ctx.fillStyle = st.dark ? "#524264" : "#F5D7C8";
  ctx.fillRect(rugX + 2, rugY + 2, rugW - 4, rugH - 4);
  ctx.fillStyle = st.dark ? "#6D5685" : "#E09E86";
  ctx.fillRect(rugX + 4, rugY + 3, rugW - 8, 1);
  ctx.fillRect(rugX + 4, rugY + rugH - 4, rugW - 8, 1);
  // 地墊兩側小流蘇
  ctx.fillStyle = st.dark ? "#826C9B" : "#FFF5EB";
  for (let fy = rugY + 1; fy < rugY + rugH; fy += 3) {
    ctx.fillRect(rugX - 2, fy, 2, 1);
    ctx.fillRect(rugX + rugW, fy, 2, 1);
  }

  // 右下角像素毛線球小玩具
  const yx = 124;
  const yy = FLOOR_Y + 13;
  ctx.fillStyle = "#261C2C";
  ctx.fillRect(yx, yy - 1, 6, 7);
  ctx.fillRect(yx - 1, yy, 8, 5);
  ctx.fillStyle = "#F472B6";
  ctx.fillRect(yx, yy, 6, 5);
  ctx.fillStyle = "#FBCFE8";
  ctx.fillRect(yx + 1, yy + 1, 3, 1);
  ctx.fillRect(yx + 2, yy + 3, 3, 1);
  ctx.fillStyle = "#EC4899";
  ctx.fillRect(yx + 6, yy + 4, 4, 1);
  ctx.fillRect(yx + 9, yy + 3, 2, 1);

  // 7. 像素貓碗（放在地墊左側，正面有小魚標誌）
  const bx = 9;
  const by = FLOOR_Y + 11;
  ctx.fillStyle = "#261C2C";
  ctx.fillRect(bx - 1, by + 1, 16, 7);
  ctx.fillStyle = "#38BDF8";
  ctx.fillRect(bx, by + 2, 14, 5);
  ctx.fillStyle = "#7DD3FC";
  ctx.fillRect(bx + 1, by + 2, 12, 1);
  ctx.fillStyle = "#0284C7";
  ctx.fillRect(bx, by + 6, 14, 1);
  // 碗身白色小魚圖樣
  ctx.fillStyle = "#E0F2FE";
  ctx.fillRect(bx + 5, by + 4, 4, 1);
  ctx.fillRect(bx + 9, by + 3, 1, 3);
  if (st.bowlFilled) {
    ctx.fillStyle = "#F97316";
    ctx.fillRect(bx + 2, by, 10, 2);
    ctx.fillStyle = "#FDBA74";
    ctx.fillRect(bx + 4, by - 1, 6, 1);
    ctx.fillStyle = "#FB7185";
    ctx.fillRect(bx + 5, by, 4, 1);
  } else {
    ctx.fillStyle = "#1E293B";
    ctx.fillRect(bx + 2, by + 1, 10, 1);
  }

  // 8. 貓咪落地陰影（CAT_SPRITES 預設頭在左，facingLeft=true 時不翻轉，向右時水平翻轉）
  const palette = getCoatPalette(st.coat);
  const sprite = CAT_SPRITES[st.pose];
  const flipX = !st.facingLeft;
  const shadowW = st.pose.startsWith("walk") || st.pose.startsWith("sleep") ? 24 : 18;
  ctx.fillStyle = st.dark ? "rgba(0,0,0,0.34)" : "rgba(70,45,30,0.18)";
  ctx.fillRect(Math.round(st.catX + (SPRITE_W - shadowW) / 2), Math.round(st.catY + SPRITE_H - 2), shadowW, 2);

  // 9. 繪製四足像素貓咪與配件
  drawSprite(ctx, sprite, palette, st.catX, st.catY, flipX);
  drawAccessory(ctx, st.accessory, st.pose, st.catX, st.catY, flipX);

  // 10. 逗貓棒（逗貓模式開啟時跟隨滑鼠）
  if (st.teasing) {
    const tx = Math.round(st.wandX);
    const ty = Math.round(st.wandY);
    const sway = Math.round(Math.sin(st.frameTick * 0.25) * 1.5);
    ctx.strokeStyle = "#FDE68A";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(tx + 14, ty - 14);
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
