export type Theme = "auto" | "dark" | "light";
const KEY = "corner-shots.theme";
export const THEME_LABEL: Record<Theme, string> = { auto: "跟隨系統", dark: "深色", light: "淺色" };
export const NEXT_THEME: Record<Theme, Theme> = { auto: "dark", dark: "light", light: "auto" };

export function loadTheme(): Theme {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "dark" || v === "light" || v === "auto") return v;
  } catch { /* 儲存空間不可用時用預設 */ }
  return "auto";
}
export function saveTheme(t: Theme) {
  try { localStorage.setItem(KEY, t); } catch { /* ignore */ }
}
export const systemDark = () => window.matchMedia("(prefers-color-scheme: dark)").matches;
export const resolveDark = (t: Theme) => (t === "auto" ? systemDark() : t === "dark");
