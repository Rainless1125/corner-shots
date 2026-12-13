/**
 * 簡報色票純邏輯:HEX/RGB/HSL 轉換、自動同色系簡報階調(10% 極淺底 / 25% 邊框 / 主色 / 深色標題)
 * 與 WCAG 2.1 對比度計算(無 DOM 依賴,可直接單元測試)。
 */

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface Hsl {
  /** 0..360 */
  h: number;
  /** 0..1 */
  s: number;
  /** 0..1 */
  l: number;
}

export type WcagLevel = "AAA" | "AA" | "AA 大字" | "不足";

export interface ContrastAnalysis {
  whiteRatio: number;
  whiteLevel: WcagLevel;
  blackRatio: number;
  blackLevel: WcagLevel;
  recommended: "white" | "black";
  recommendedHex: "#FFFFFF" | "#000000";
  recommendedLabel: "建議配白字" | "建議配黑字";
  /** 把這個顏色當成文字放在白底投影片(#FFFFFF)上的對比度 */
  onWhiteRatio: number;
  onWhiteLevel: WcagLevel;
  readableOnWhite: boolean;
}

export type SlideToneId = "tint10" | "tint25" | "base" | "title";

export interface SlideTone {
  id: SlideToneId;
  label: string;
  usage: string;
  hex: string;
  rgb: Rgb;
  textHex: "#FFFFFF" | "#000000";
}

export const WHITE: Rgb = { r: 255, g: 255, b: 255 };
export const BLACK: Rgb = { r: 0, g: 0, b: 0 };

const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

/** 解析 `#1D4ED8`、`1d4ed8`、`#369`、`369` 為 RGB;格式錯誤回傳 null */
export function parseHex(input: string): Rgb | null {
  const raw = input.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]+$/.test(raw)) return null;
  if (raw.length === 3) {
    const r = parseInt(raw[0] + raw[0], 16);
    const g = parseInt(raw[1] + raw[1], 16);
    const b = parseInt(raw[2] + raw[2], 16);
    return { r, g, b };
  }
  if (raw.length === 6) {
    const r = parseInt(raw.slice(0, 2), 16);
    const g = parseInt(raw.slice(2, 4), 16);
    const b = parseInt(raw.slice(4, 6), 16);
    return { r, g, b };
  }
  return null;
}

export function rgbToHex(c: Rgb): string {
  const h = (n: number) => clampByte(n).toString(16).toUpperCase().padStart(2, "0");
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

export function formatRgb(c: Rgb): string {
  return `rgb(${clampByte(c.r)}, ${clampByte(c.g)}, ${clampByte(c.b)})`;
}

export function formatRgbChannels(c: Rgb): string {
  return `R ${clampByte(c.r)} · G ${clampByte(c.g)} · B ${clampByte(c.b)}`;
}

/** 線性混合兩色:weightB=0.1 代表 90% a + 10% b */
export function mixRgb(a: Rgb, b: Rgb, weightB: number): Rgb {
  const w = Math.max(0, Math.min(1, weightB));
  return {
    r: clampByte(a.r * (1 - w) + b.r * w),
    g: clampByte(a.g * (1 - w) + b.g * w),
    b: clampByte(a.b * (1 - w) + b.b * w),
  };
}

export function rgbToHsl(c: Rgb): Hsl {
  const r = clampByte(c.r) / 255;
  const g = clampByte(c.g) / 255;
  const b = clampByte(c.b) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s, l };
}

export function hslToRgb(hsl: Hsl): Rgb {
  const h = ((hsl.h % 360) + 360) % 360;
  const s = Math.max(0, Math.min(1, hsl.s));
  const l = Math.max(0, Math.min(1, hsl.l));
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (h < 60) [r1, g1, b1] = [c, x, 0];
  else if (h < 120) [r1, g1, b1] = [x, c, 0];
  else if (h < 180) [r1, g1, b1] = [0, c, x];
  else if (h < 240) [r1, g1, b1] = [0, x, c];
  else if (h < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];
  return {
    r: clampByte((r1 + m) * 255),
    g: clampByte((g1 + m) * 255),
    b: clampByte((b1 + m) * 255),
  };
}

/** WCAG 2.1 相對亮度(sRGB 線性化) */
export function relativeLuminance(c: Rgb): number {
  const lin = (v: number) => {
    const s = clampByte(v) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

/** WCAG 2.1 對比度比值(1.0 ~ 21.0) */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

export function wcagLevel(ratio: number): WcagLevel {
  if (ratio >= 7.0) return "AAA";
  if (ratio >= 4.5) return "AA";
  if (ratio >= 3.0) return "AA 大字";
  return "不足";
}

export function formatRatio(ratio: number): string {
  return `${ratio.toFixed(1)}:1`;
}

/** 評估某顏色在簡報／投影機上的字色建議與白底可讀性 */
export function analyzeSlideContrast(bg: Rgb): ContrastAnalysis {
  const whiteRatio = contrastRatio(bg, WHITE);
  const blackRatio = contrastRatio(bg, BLACK);
  const recommended = whiteRatio >= blackRatio ? "white" : "black";
  return {
    whiteRatio,
    whiteLevel: wcagLevel(whiteRatio),
    blackRatio,
    blackLevel: wcagLevel(blackRatio),
    recommended,
    recommendedHex: recommended === "white" ? "#FFFFFF" : "#000000",
    recommendedLabel: recommended === "white" ? "建議配白字" : "建議配黑字",
    onWhiteRatio: whiteRatio,
    onWhiteLevel: wcagLevel(whiteRatio),
    readableOnWhite: whiteRatio >= 4.5,
  };
}

/**
 * 依品牌主色自動生成 4 階簡報配色:
 * - 極淺底 10%:與白底混合 10%,適合資訊卡與表格底色
 * - 邊框 25%:與白底混合 25%,適合卡片邊框、表頭底色、分隔線
 * - 主色 100%:原品牌主色,適合圖表、標籤、按鈕強調
 * - 深色標題:保留色相並以二分搜尋壓低明度,確保放在極淺底(10%)與白底上皆達 WCAG AAA(≥7:1)
 */
export function generateSlideScale(base: Rgb): SlideTone[] {
  const tint10 = mixRgb(WHITE, base, 0.1);
  const tint25 = mixRgb(WHITE, base, 0.25);

  const hsl = rgbToHsl(base);
  const titleSat = hsl.s < 0.06 ? hsl.s : Math.min(0.86, Math.max(hsl.s * 0.92, 0.34));
  // 確保深色標題比主色更深(若主色已極深則維持低明度),並保證在 tint10 上達到 ≥ 7:1(AAA)
  let lo = 0.06;
  let hi = Math.min(Math.max(hsl.l * 0.68, 0.14), 0.36);
  let titleRgb = hslToRgb({ h: hsl.h, s: titleSat, l: lo });
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2;
    const cand = hslToRgb({ h: hsl.h, s: titleSat, l: mid });
    const onTint = contrastRatio(cand, tint10);
    const onWhite = contrastRatio(cand, WHITE);
    if (onTint >= 7.0 && onWhite >= 7.5) {
      titleRgb = cand;
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const pickText = (c: Rgb): "#FFFFFF" | "#000000" =>
    contrastRatio(c, WHITE) >= contrastRatio(c, BLACK) ? "#FFFFFF" : "#000000";

  return [
    { id: "tint10", label: "極淺底 10%", usage: "資訊卡與表格底色", hex: rgbToHex(tint10), rgb: tint10, textHex: pickText(tint10) },
    { id: "tint25", label: "邊框 25%", usage: "卡片框線與表頭底", hex: rgbToHex(tint25), rgb: tint25, textHex: pickText(tint25) },
    { id: "base", label: "主色 100%", usage: "主視覺與圖表強調", hex: rgbToHex(base), rgb: base, textHex: pickText(base) },
    { id: "title", label: "深色標題", usage: "標題與重點文字", hex: rgbToHex(titleRgb), rgb: titleRgb, textHex: pickText(titleRgb) },
  ];
}

export function formatScaleSummary(tones: SlideTone[]): string {
  return tones.map((t) => `${t.label}：${t.hex} (${formatRgb(t.rgb)})`).join("\n");
}
