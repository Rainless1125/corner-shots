export interface PinVarDef {
  token: string;
  label: string;
  desc: string;
}

/** 釘選動態變數定義(須與 src-tauri/src/cliplogic.rs 的 expand_pin_vars 一致) */
export const PIN_VARS: PinVarDef[] = [
  { token: "{{date}}", label: "日期", desc: "今天日期 (YYYY-MM-DD)" },
  { token: "{{time}}", label: "時間", desc: "目前時間 (HH:MM)" },
  { token: "{{datetime}}", label: "日期時間", desc: "今天日期與時間" },
  { token: "{{date8}}", label: "8碼日期", desc: "無分隔日期 (YYYYMMDD)" },
  { token: "{{weekday}}", label: "星期", desc: "中文星期 (週一～週日)" },
];

const WEEKDAYS = ["週日", "週一", "週二", "週三", "週四", "週五", "週六"];
const VAR_RE = /\{\{(date|time|datetime|date8|weekday)\}\}/g;

export function hasPinVars(text: string): boolean {
  return PIN_VARS.some((v) => text.includes(v.token));
}

export function expandPinVars(text: string, now: Date = new Date()): string {
  if (!hasPinVars(text)) return text;
  const y = String(now.getFullYear()).padStart(4, "0");
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  const map: Record<string, string> = {
    date: `${y}-${m}-${d}`,
    time: `${hh}:${mm}`,
    datetime: `${y}-${m}-${d} ${hh}:${mm}`,
    date8: `${y}${m}${d}`,
    weekday: WEEKDAYS[now.getDay()] ?? "",
  };
  return text.replace(VAR_RE, (_, key: string) => map[key] ?? _);
}
