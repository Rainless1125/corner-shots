/**
 * 圖片標註視窗內建的 32 種常用辦公／寄信／簡報純向量圖示（24 × 24 viewBox）。
 * UI 預覽（SVG）與 Canvas 繪製（Path2D）共用同一份幾何定義，確保 100% 可自由選色、任意縮放不失真、零外部依賴。
 */

export type StampCategoryId = "review" | "slide" | "office" | "system";

export type StampIconId =
  // 審核狀態 (8)
  | "check"
  | "cross"
  | "warn"
  | "question"
  | "info"
  | "ban"
  | "plus"
  | "minus"
  // 簡報重點 (8)
  | "star"
  | "thumb-up"
  | "thumb-down"
  | "heart"
  | "bulb"
  | "pin"
  | "flag"
  | "trend-up"
  // 寄信辦公 (8)
  | "mail"
  | "paperclip"
  | "calendar"
  | "clock"
  | "file"
  | "folder"
  | "dollar"
  | "user"
  // 系統操作 (8)
  | "cursor"
  | "search"
  | "gear"
  | "lock"
  | "download"
  | "upload"
  | "link"
  | "bell";

export interface StampIconDef {
  id: StampIconId;
  label: string;
  category: StampCategoryId;
  /** 24×24 viewBox 的向量線段路徑（以 stroke 繪製，round cap/join） */
  strokes?: readonly string[];
  /** 24×24 viewBox 的實心填色路徑（以 fill 繪製） */
  fills?: readonly string[];
  /** 24×24 viewBox 的實心圓點 [cx, cy, r] */
  dots?: readonly [number, number, number][];
}

export const STAMP_CATEGORIES: { id: StampCategoryId; label: string }[] = [
  { id: "review", label: "審核狀態" },
  { id: "slide", label: "簡報重點" },
  { id: "office", label: "寄信辦公" },
  { id: "system", label: "系統操作" },
];

/** 底部快捷列預設常駐的 8 個最高頻圖示 */
export const QUICK_STAMP_IDS: readonly StampIconId[] = [
  "check",
  "cross",
  "warn",
  "question",
  "star",
  "thumb-up",
  "bulb",
  "pin",
];

export const STAMP_ICONS: readonly StampIconDef[] = [
  // ==================== 1. 審核狀態 (8) ====================
  {
    id: "check",
    label: "打勾",
    category: "review",
    strokes: ["M4.5 12.8l5 5.2L19.5 6.8"],
  },
  {
    id: "cross",
    label: "打叉",
    category: "review",
    strokes: ["M6 6l12 12", "M18 6L6 18"],
  },
  {
    id: "warn",
    label: "警示",
    category: "review",
    strokes: [
      "M10.4 4.2L2.8 17.6A1.8 1.8 0 0 0 4.4 20.3h15.2a1.8 1.8 0 0 0 1.6-2.7L13.6 4.2a1.8 1.8 0 0 0-3.2 0Z",
      "M12 9.2v4.6",
    ],
    dots: [[12, 16.9, 1.15]],
  },
  {
    id: "question",
    label: "疑問",
    category: "review",
    strokes: ["M8.6 8.6a3.5 3.5 0 1 1 5.6 2.8c-1.1.8-2.2 1.4-2.2 2.9v.5"],
    dots: [[12, 18.4, 1.25]],
  },
  {
    id: "info",
    label: "資訊",
    category: "review",
    strokes: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z", "M12 11.2v5.3"],
    dots: [[12, 7.9, 1.15]],
  },
  {
    id: "ban",
    label: "禁止",
    category: "review",
    strokes: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z", "M5.7 5.7l12.6 12.6"],
  },
  {
    id: "plus",
    label: "新增",
    category: "review",
    strokes: ["M12 5v14", "M5 12h14"],
  },
  {
    id: "minus",
    label: "移除",
    category: "review",
    strokes: ["M5 12h14"],
  },

  // ==================== 2. 簡報重點 (8) ====================
  {
    id: "star",
    label: "星號",
    category: "slide",
    fills: ["M12 2.8l2.85 5.78 6.38.93-4.62 4.5 1.09 6.36L12 17.36l-5.7 3.01 1.09-6.36-4.62-4.5 6.38-.93Z"],
  },
  {
    id: "thumb-up",
    label: "讚",
    category: "slide",
    strokes: [
      "M7.5 10.5v9.5H4.2a1.2 1.2 0 0 1-1.2-1.2v-7.1a1.2 1.2 0 0 1 1.2-1.2h3.3Z",
      "M7.5 10.5l3.3-6.3a1.9 1.9 0 0 1 3.4 1.3l-.6 4h5.1a2 2 0 0 1 2 2.4l-1.2 6.2a2.2 2.2 0 0 1-2.2 1.9H7.5",
    ],
  },
  {
    id: "thumb-down",
    label: "倒讚",
    category: "slide",
    strokes: [
      "M7.5 13.5V4H4.2A1.2 1.2 0 0 0 3 5.2v7.1a1.2 1.2 0 0 0 1.2 1.2h3.3Z",
      "M7.5 13.5l3.3 6.3a1.9 1.9 0 0 0 3.4-1.3l-.6-4h5.1a2 2 0 0 0 2-2.4l-1.2-6.2A2.2 2.2 0 0 0 17.3 4H7.5",
    ],
  },
  {
    id: "heart",
    label: "愛心",
    category: "slide",
    fills: [
      "M12 20.4l-1.2-1.1C6.1 15 3 12.2 3 8.7A4.7 4.7 0 0 1 7.7 4c1.7 0 3.3.8 4.3 2.1A5.4 5.4 0 0 1 16.3 4 4.7 4.7 0 0 1 21 8.7c0 3.5-3.1 6.3-7.8 10.6Z",
    ],
  },
  {
    id: "bulb",
    label: "燈泡",
    category: "slide",
    strokes: [
      "M9 18h6",
      "M10 21h4",
      "M12 3a6.2 6.2 0 0 0-3.8 11.1c.7.6 1.1 1.3 1.2 2.1h5.2c.1-.8.5-1.5 1.2-2.1A6.2 6.2 0 0 0 12 3Z",
    ],
  },
  {
    id: "pin",
    label: "圖釘",
    category: "slide",
    strokes: [
      "M14.5 3.5l6 6",
      "M15.6 4.6l-3.4 3.4-4 .8 7 7 .8-4 3.4-3.4",
      "M9.2 14.8L4 20",
    ],
  },
  {
    id: "flag",
    label: "旗標",
    category: "slide",
    strokes: ["M5.5 21V4", "M5.5 4.5h12.5l-2.6 4.3 2.6 4.2H5.5"],
  },
  {
    id: "trend-up",
    label: "成長趨勢",
    category: "slide",
    strokes: ["M3.5 17.5l5.5-5.5 4 4 7.5-8.5", "M15.2 7.5h5.3v5.3"],
  },

  // ==================== 3. 寄信辦公 (8) ====================
  {
    id: "mail",
    label: "信件",
    category: "office",
    strokes: [
      "M3.5 6.5a1.5 1.5 0 0 1 1.5-1.5h14a1.5 1.5 0 0 1 1.5 1.5v11a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5v-11Z",
      "M4.2 6.6L12 12.6l7.8-6",
    ],
  },
  {
    id: "paperclip",
    label: "附件",
    category: "office",
    strokes: [
      "M18.8 11.4l-7.9 7.9a4.6 4.6 0 0 1-6.5-6.5l8.5-8.5a3.1 3.1 0 0 1 4.4 4.4l-8.4 8.4a1.5 1.5 0 0 1-2.2-2.2l7.6-7.6",
    ],
  },
  {
    id: "calendar",
    label: "行事曆",
    category: "office",
    strokes: [
      "M4 7.5A1.5 1.5 0 0 1 5.5 6h13A1.5 1.5 0 0 1 20 7.5v11A1.5 1.5 0 0 1 18.5 20h-13A1.5 1.5 0 0 1 4 18.5v-11Z",
      "M8 3.5v3",
      "M16 3.5v3",
      "M4 10.5h16",
    ],
    dots: [[8.5, 14.8, 1.1], [12, 14.8, 1.1], [15.5, 14.8, 1.1]],
  },
  {
    id: "clock",
    label: "時鐘",
    category: "office",
    strokes: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z", "M12 7.2V12l3.4 2.2"],
  },
  {
    id: "file",
    label: "文件",
    category: "office",
    strokes: [
      "M6.5 3.5h7.2L18.5 8.3v12.2a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-16a1 1 0 0 1 1-1Z",
      "M13.5 3.5v5h5",
      "M9 12.5h6",
      "M9 16.2h6",
    ],
  },
  {
    id: "folder",
    label: "資料夾",
    category: "office",
    strokes: [
      "M3.5 6.5A1.5 1.5 0 0 1 5 5h4.3l2 2.2H19A1.5 1.5 0 0 1 20.5 8.7v9.8A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5v-12Z",
    ],
  },
  {
    id: "dollar",
    label: "金額",
    category: "office",
    strokes: [
      "M12 3.2v17.6",
      "M16.2 7.6c0-1.6-1.8-2.7-4.2-2.7s-4 1.1-4 2.8c0 1.8 1.5 2.5 4.2 3.1 2.7.6 4.2 1.4 4.2 3.4 0 1.9-1.8 3.2-4.4 3.2s-4.3-1.2-4.4-3",
    ],
  },
  {
    id: "user",
    label: "聯絡人",
    category: "office",
    strokes: [
      "M12 11.8a3.9 3.9 0 1 0 0-7.8 3.9 3.9 0 0 0 0 7.8Z",
      "M4.8 20.2a7.2 7.2 0 0 1 14.4 0",
    ],
  },

  // ==================== 4. 系統操作 (8) ====================
  {
    id: "cursor",
    label: "點擊",
    category: "system",
    fills: ["M5.5 3.5L18.5 12.2l-5.7 1.1-2.5 5.7Z"],
    strokes: ["M13.2 13.8l4.5 5.5"],
  },
  {
    id: "search",
    label: "搜尋",
    category: "system",
    strokes: ["M10.8 17.6a6.8 6.8 0 1 0 0-13.6 6.8 6.8 0 0 0 0 13.6Z", "M16 16l4.4 4.4"],
  },
  {
    id: "gear",
    label: "設定",
    category: "system",
    strokes: [
      "M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z",
      "M12 3.4v2.3",
      "M12 18.3v2.3",
      "M3.4 12h2.3",
      "M18.3 12h2.3",
      "M5.9 5.9l1.7 1.7",
      "M16.4 16.4l1.7 1.7",
      "M18.1 5.9l-1.7 1.7",
      "M7.6 16.4l-1.7 1.7",
      "M12 18.3a6.3 6.3 0 1 0 0-12.6 6.3 6.3 0 0 0 0 12.6Z",
    ],
  },
  {
    id: "lock",
    label: "上鎖",
    category: "system",
    strokes: [
      "M5.5 11.5h13a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19v-6a1.5 1.5 0 0 1 1.5-1.5Z",
      "M8.2 11.5V8.2a3.8 3.8 0 0 1 7.6 0v3.3",
    ],
    dots: [[12, 15.8, 1.2]],
  },
  {
    id: "download",
    label: "下載",
    category: "system",
    strokes: [
      "M12 4v11",
      "M7.6 11.2L12 15.6l4.4-4.4",
      "M4.5 17.5v1.3A1.2 1.2 0 0 0 5.7 20h12.6a1.2 1.2 0 0 0 1.2-1.2v-1.3",
    ],
  },
  {
    id: "upload",
    label: "上傳",
    category: "system",
    strokes: [
      "M12 15.6V4.6",
      "M7.6 8.8L12 4.4l4.4 4.4",
      "M4.5 17.5v1.3A1.2 1.2 0 0 0 5.7 20h12.6a1.2 1.2 0 0 0 1.2-1.2v-1.3",
    ],
  },
  {
    id: "link",
    label: "連結",
    category: "system",
    strokes: [
      "M10.2 13.8a4.2 4.2 0 0 0 6 .3l2.6-2.6a4.2 4.2 0 0 0-6-6l-1.5 1.5",
      "M13.8 10.2a4.2 4.2 0 0 0-6-.3L5.2 12.5a4.2 4.2 0 0 0 6 6l1.5-1.5",
    ],
  },
  {
    id: "bell",
    label: "通知",
    category: "system",
    strokes: [
      "M18 16.5H6c1.1-1 1.8-2.6 1.8-5.3a4.2 4.2 0 1 1 8.4 0c0 2.7.7 4.3 1.8 5.3Z",
      "M9.8 19.3a2.4 2.4 0 0 0 4.4 0",
    ],
  },
];

export const STAMP_ICON_MAP: Record<StampIconId, StampIconDef> = Object.fromEntries(
  STAMP_ICONS.map((item) => [item.id, item]),
) as Record<StampIconId, StampIconDef>;

export function isStampIconId(value: string): value is StampIconId {
  return Object.prototype.hasOwnProperty.call(STAMP_ICON_MAP, value);
}

export function getStampIcon(id: StampIconId): StampIconDef {
  return STAMP_ICON_MAP[id] ?? STAMP_ICONS[0];
}
