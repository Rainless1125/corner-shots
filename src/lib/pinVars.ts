export interface PinVarsValues {
  myName: string;
  myPhone: string;
  myEmail: string;
  myAddress: string;
  customText01: string;
  customText02: string;
  customText03: string;
}

export const EMPTY_PIN_VARS: PinVarsValues = {
  myName: "",
  myPhone: "",
  myEmail: "",
  myAddress: "",
  customText01: "",
  customText02: "",
  customText03: "",
};

export interface PinVarDef {
  token: string;
  label: string;
  desc: string;
  field?: keyof PinVarsValues;
  multiline?: boolean;
  placeholder?: string;
}

/** 時間動態變數(須與 src-tauri/src/cliplogic.rs 的 expand_pin_vars 一致) */
export const TIME_PIN_VARS: PinVarDef[] = [
  { token: "{{date}}", label: "日期", desc: "今天日期 (YYYY-MM-DD)" },
  { token: "{{time}}", label: "時間", desc: "目前時間 (HH:MM)" },
  { token: "{{datetime}}", label: "日期時間", desc: "今天日期與時間" },
  { token: "{{date8}}", label: "8碼日期", desc: "無分隔日期 (YYYYMMDD)" },
  { token: "{{weekday}}", label: "星期", desc: "中文星期 (週一～週日)" },
];

/** 使用者在設定中填寫的自訂變數 */
export const CUSTOM_PIN_VARS: (PinVarDef & { field: keyof PinVarsValues })[] = [
  { token: "{{MyName}}", label: "姓名", desc: "我的姓名", field: "myName", placeholder: "例如 王小明" },
  { token: "{{MyPhone}}", label: "電話", desc: "我的電話", field: "myPhone", placeholder: "例如 0912-345-678" },
  { token: "{{MyEmail}}", label: "Email", desc: "我的 Email", field: "myEmail", placeholder: "例如 name@example.com" },
  { token: "{{MyAddress}}", label: "地址", desc: "我的地址", field: "myAddress", placeholder: "例如 台北市信義區…" },
  { token: "{{CustomText_01}}", label: "自訂文字 1", desc: "自訂文字 1", field: "customText01", multiline: true, placeholder: "例如 統一編號、公司抬頭或常用簽名…" },
  { token: "{{CustomText_02}}", label: "自訂文字 2", desc: "自訂文字 2", field: "customText02", multiline: true, placeholder: "選填,支援多行文字" },
  { token: "{{CustomText_03}}", label: "自訂文字 3", desc: "自訂文字 3", field: "customText03", multiline: true, placeholder: "選填,支援多行文字" },
];

export const PIN_VARS: PinVarDef[] = [...TIME_PIN_VARS, ...CUSTOM_PIN_VARS];

const WEEKDAYS = ["週日", "週一", "週二", "週三", "週四", "週五", "週六"];
const VAR_RE = /\{\{(date|time|datetime|date8|weekday|MyName|MyPhone|MyEmail|MyAddress|CustomText_01|CustomText_02|CustomText_03)\}\}/g;

export function hasPinVars(text: string): boolean {
  return PIN_VARS.some((v) => text.includes(v.token));
}

/** 回傳文字中引用到、但尚未在設定填寫的自訂變數名稱清單 */
export function unsetCustomVars(text: string, vars?: Partial<PinVarsValues>): string[] {
  return CUSTOM_PIN_VARS
    .filter((v) => text.includes(v.token) && !(vars?.[v.field] ?? "").trim())
    .map((v) => v.token);
}

export function expandPinVars(text: string, vars?: Partial<PinVarsValues>, now: Date = new Date()): string {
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
    MyName: vars?.myName ?? "",
    MyPhone: vars?.myPhone ?? "",
    MyEmail: vars?.myEmail ?? "",
    MyAddress: vars?.myAddress ?? "",
    CustomText_01: vars?.customText01 ?? "",
    CustomText_02: vars?.customText02 ?? "",
    CustomText_03: vars?.customText03 ?? "",
  };
  return text.replace(VAR_RE, (full, key: string) => (key in map ? map[key] : full));
}
