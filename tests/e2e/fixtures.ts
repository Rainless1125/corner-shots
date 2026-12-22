/**
 * 介面測試的共用工具:模擬 Tauri 後端(IPC),讓前端在一般瀏覽器裡執行。
 *
 * - 每個測試用 `data` 描述初始資料;常見指令(新增、刪除、排序、釘選…)會照實改變模擬狀態,
 *   並送出對應的變更事件,讓畫面像真的程式一樣更新。
 * - `calls()` 取得前端呼叫過的指令,用來驗證「送出了什麼」。
 * - `show()` 模擬視窗彈出;`emit()` 模擬後端事件。
 */
import { test as base, expect, type Page } from "@playwright/test";

export interface MockData {
  tab?: "shots" | "clips" | "pins" | "files" | "shortcuts" | "notes" | "tools";
  version?: string;
  shots?: { id: string; path: string; name: string; modifiedMs: number }[];
  clipboardEnabled?: boolean;
  clips?: { id: number; kind?: "text" | "image"; text: string; width?: number; height?: number; copiedMs: number }[];
  pins?: { id: number; text: string; copiedMs: number }[];
  pinVars?: { myName?: string; myPhone?: string; myEmail?: string; myAddress?: string; customText01?: string; customText02?: string; customText03?: string };
  files?: { id: number; path: string; name: string; dir: string; isDir: boolean; exists: boolean; copiedMs: number }[];
  shortcuts?: { id: number; name: string; target: string; kind: "url" | "folder" | "file" | "missing" }[];
  notes?: { id: number; text: string; updatedMs: number }[];
  palettes?: { id: number; name: string; colors: { hex: string; name: string; r: number; g: number; b: number }[] }[];
  settings?: Record<string, unknown>;
  /** 模擬 plugin:dialog|open 的回傳路徑(null 表示使用者按取消) */
  dialogResult?: string | null;
  /** 模擬 plugin:dialog|save 的回傳路徑(null 表示使用者按取消) */
  saveDialogResult?: string | null;
  /** 模擬 import_backup 的回傳摘要與還原後的新設定 */
  importResult?: {
    pins: number;
    shortcuts: number;
    notes: number;
    palettes?: number;
    hotkeyWarning?: string | null;
    settings?: Record<string, unknown>;
  };
  /** 模擬圖片標註視窗載入的原圖資訊 */
  editorImage?: { rev: number; name: string; width: number; height: number } | null;
  /** 模擬螢幕釘選浮窗載入的圖片資訊 */
  pinImage?: { id: number; name: string; width: number; height: number; baseWidth: number; baseHeight: number; initialZoom: number } | null;
  /** 模擬療癒像素貓咪的初始資料 */
  cat?: Partial<{
    name: string;
    coat: string;
    accessory: string;
    level: number;
    exp: number;
    cans: number;
    mood: number;
    hunger: number;
    totalMinutes: number;
    progressSeconds: number;
    totalPets: number;
    totalFeeds: number;
    totalPlays: number;
    adoptedAt: number;
  }>;
  /** 指令名稱 → 讓該指令失敗並回傳的錯誤訊息 */
  fail?: Record<string, string>;
}

const DEFAULT_CAT = {
  name: "橘子",
  coat: "orange",
  accessory: "none",
  level: 1,
  exp: 0,
  cans: 3,
  mood: 85,
  hunger: 80,
  totalMinutes: 0,
  progressSeconds: 0,
  totalPets: 0,
  totalFeeds: 0,
  totalPlays: 0,
  adoptedAt: 1700000000000,
};

const DEFAULT_PIN_VARS = {
  myName: "", myPhone: "", myEmail: "", myAddress: "",
  customText01: "", customText02: "", customText03: "",
};

const DEFAULT_SETTINGS = {
  library: { folder: "C:\\Users\\me\\Pictures\\Screenshots", maxItems: 60 },
  hotCorner: { enabled: true, skipFullscreen: true, corner: "bottom-right", edgePx: 5, dwellMs: 250 },
  clipboard: { enabled: true, maxItems: 50 },
  popup: { closeMode: "leave" },
  hotkey: {
    enabled: false, keys: "Ctrl+Alt+Space",
    ocrEnabled: false, ocrKeys: "Ctrl+Alt+KeyO",
    colorEnabled: false, colorKeys: "Ctrl+Alt+KeyC",
  },
  pinVars: DEFAULT_PIN_VARS,
  autostart: false,
};

/** 在頁面載入前注入的模擬後端(在瀏覽器內執行,不能引用外部變數) */
function installMock(
  data: Required<Omit<MockData, "tab" | "fail" | "dialogResult" | "saveDialogResult" | "importResult" | "editorImage" | "pinImage" | "pinVars" | "cat">> & {
    tab: string;
    dialogResult: string | null;
    saveDialogResult: string | null;
    importResult: MockData["importResult"] | null;
    editorImage: MockData["editorImage"] | null;
    pinImage: MockData["pinImage"] | null;
    cat: typeof DEFAULT_CAT;
    fail: Record<string, string>;
    pinVars: typeof DEFAULT_PIN_VARS;
  },
) {
  const w = window as unknown as Record<string, unknown>;
  const handlers: Record<string, Map<number, number>> = {};
  const calls: string[] = [];
  const st = data;
  let nextId = 1000;
  let nextEventId = 1;

  const emit = (event: string, payload: unknown = null) => {
    const map = handlers[event];
    if (!map) return;
    for (const [eid, hid] of map.entries()) {
      const cb = w["_" + hid] as ((e: unknown) => void) | undefined;
      if (cb) cb({ event, id: eid, payload });
    }
  };
  const changed = (event: string) => setTimeout(() => emit(event), 0);
  // 跟真正的後端一樣,每次都傳回新的資料(若傳回同一個陣列,React 會認為沒有變化而不重繪)
  const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
  const reorder = <T extends { id: number }>(list: T[], ids: number[]) =>
    ids.map((id) => list.find((x) => x.id === id)).filter((x): x is T => !!x).concat(list.filter((x) => !ids.includes(x.id)));
  const expToNext = (lv: number) => 60 + (Math.max(1, lv) - 1) * 35;
  const catView = () => {
    const c = st.cat;
    return copy({ ...c, expToNext: expToNext(c.level), nextRewardSecs: 1800 - (c.progressSeconds % 1800) });
  };
  const grantCatExp = (gain: number) => {
    st.cat.exp += gain;
    let leveledUp = 0;
    while (st.cat.exp >= expToNext(st.cat.level)) {
      st.cat.exp -= expToNext(st.cat.level);
      st.cat.level += 1;
      leveledUp += 1;
    }
    return leveledUp;
  };

  w.__mock = { calls, emit, state: st };
  w.__TAURI_INTERNALS__ = {
    transformCallback: (cb: unknown) => {
      const id = Math.floor(Math.random() * 1e9);
      w["_" + id] = cb;
      return id;
    },
    convertFileSrc: (path: string, protocol: string) => {
      const isEd = path.startsWith("editor-");
      const isPin = path.startsWith("pin-");
      const ew = isEd && st.editorImage ? st.editorImage.width : isPin && st.pinImage ? st.pinImage.width : 300;
      const eh = isEd && st.editorImage ? st.editorImage.height : isPin && st.pinImage ? st.pinImage.height : 190;
      return `data:image/svg+xml,${encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${ew}" height="${eh}"><rect width="${ew}" height="${eh}" fill="#3b82f6"/><text x="10" y="30">${protocol}:${path}</text></svg>`,
      )}`;
    },
    invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
      if (cmd === "plugin:event|listen") {
        const ev = args.event as string;
        const eid = nextEventId++;
        (handlers[ev] ??= new Map()).set(eid, args.handler as number);
        return eid;
      }
      if (cmd === "plugin:event|unlisten") {
        const ev = args.event as string;
        const eid = args.eventId as number;
        handlers[ev]?.delete(eid);
        return 0;
      }
      calls.push(Object.keys(args).length ? `${cmd} ${JSON.stringify(args)}` : cmd);
      if (st.fail[cmd]) throw st.fail[cmd];
      switch (cmd) {
        case "plugin:app|version": return st.version;
        case "plugin:dialog|open": {
          // 模擬 Windows 原生檔案選擇器搶走焦點,觸發目前輸入框的 blur
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
          return st.dialogResult;
        }
        case "plugin:dialog|save": {
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
          return st.saveDialogResult;
        }
        case "get_settings": return copy(st.settings);
        case "get_editor_image": return st.editorImage ? copy(st.editorImage) : null;
        case "copy_edited_image": return;
        case "save_edited_image_to_screenshots": return "edit_20261213_130000.png";
        case "save_edited_image_as": {
          const p = String(args.path ?? "");
          return p.split(/[\\/]/).filter(Boolean).pop() ?? p;
        }
        case "pin_image": return nextId++;
        case "pin_edited_image": return nextId++;
        case "get_pin_image":
          return st.pinImage && st.pinImage.id === args.id ? copy(st.pinImage) : null;
        case "resize_pin_window": {
          const z = Math.max(0.25, Math.min(4, Number(args.zoom ?? 1)));
          const bw = st.pinImage?.baseWidth ?? 480;
          const bh = st.pinImage?.baseHeight ?? 320;
          return { width: Math.round(bw * z), height: Math.round(bh * z), zoom: z };
        }
        case "pin_start_drag":
        case "copy_pin_image":
        case "open_pin_in_editor":
        case "close_pin_window":
        case "close_all_pin_windows":
          return;
        case "get_cat":
        case "reload_cat":
          return catView();
        case "pet_cat": {
          st.cat.totalPets += 1;
          st.cat.mood = Math.min(100, st.cat.mood + 8);
          const leveledUp = grantCatExp(5);
          return { cat: catView(), expGained: 5, leveledUp };
        }
        case "play_cat": {
          st.cat.totalPlays += 1;
          st.cat.mood = Math.min(100, st.cat.mood + 16);
          st.cat.hunger = Math.max(15, st.cat.hunger - 4);
          const leveledUp = grantCatExp(12);
          return { cat: catView(), expGained: 12, leveledUp };
        }
        case "feed_cat": {
          if (st.cat.cans <= 0) throw "目前沒有罐頭了，開著程式每 30 分鐘會自動補 1 罐喔！";
          st.cat.cans -= 1;
          st.cat.totalFeeds += 1;
          st.cat.hunger = Math.min(100, st.cat.hunger + 35);
          st.cat.mood = Math.min(100, st.cat.mood + 15);
          const leveledUp = grantCatExp(40);
          return { cat: catView(), expGained: 40, leveledUp };
        }
        case "update_cat_profile": {
          if (typeof args.name === "string") {
            const trimmed = args.name.trim();
            if (!trimmed) throw "請幫貓咪取個名字";
            st.cat.name = trimmed.slice(0, 16);
          }
          if (typeof args.coat === "string") st.cat.coat = args.coat;
          if (typeof args.accessory === "string") st.cat.accessory = args.accessory;
          return catView();
        }
        case "save_clip_image_to_screenshots": return "clip_20261213_120000.png";
        case "save_clip_image_as": {
          const p = String(args.path ?? "");
          return p.split(/[\\/]/).filter(Boolean).pop() ?? p;
        }
        case "export_backup":
          return {
            pins: st.pins.length,
            shortcuts: st.shortcuts.length,
            notes: st.notes.length,
            palettes: st.palettes.length,
            hotkeyWarning: null,
          };
        case "import_backup": {
          const r = st.importResult ?? { pins: 2, shortcuts: 3, notes: 1, palettes: 1, hotkeyWarning: null };
          if (r.settings) st.settings = { ...st.settings, ...r.settings };
          return {
            pins: r.pins,
            shortcuts: r.shortcuts,
            notes: r.notes,
            palettes: r.palettes ?? 0,
            hotkeyWarning: r.hotkeyWarning ?? null,
          };
        }
        case "set_vibrancy": return true;
        case "launch_screenshot": return;
        case "list_screenshots": return copy({ folder: "C:\\s", exists: true, items: st.shots });
        case "list_clipboard": return copy({ enabled: st.clipboardEnabled, pins: st.pins, items: st.clips, pinVars: st.pinVars });
        case "list_files": return copy(st.files);
        case "list_shortcuts": return copy(st.shortcuts);
        case "list_palettes": return copy(st.palettes);
        case "create_palette": {
          const name = String(args.name ?? "").trim();
          if (!name) throw "請輸入色票組名稱";
          if (st.palettes.some((p) => p.name.toLowerCase() === name.toLowerCase())) throw "已有同名的色票組";
          const created = { id: nextId++, name, colors: [] };
          st.palettes.push(created);
          changed("palettes-changed");
          return copy(created);
        }
        case "rename_palette": {
          const id = args.id as number;
          const name = String(args.name ?? "").trim();
          if (!name) throw "請輸入色票組名稱";
          const p = st.palettes.find((x) => x.id === id);
          if (!p) throw "找不到這個色票組";
          p.name = name;
          changed("palettes-changed");
          return;
        }
        case "delete_palette":
          st.palettes = st.palettes.filter((x) => x.id !== args.id);
          changed("palettes-changed");
          return;
        case "add_palette_color": {
          const id = args.paletteId as number;
          const raw = String(args.hex ?? "").trim().replace(/^#/, "");
          const full = raw.length === 3 ? raw.split("").map((c) => c + c).join("") : raw;
          if (!/^[0-9a-fA-F]{6}$/.test(full)) throw "色碼格式錯誤";
          const hex = `#${full.toUpperCase()}`;
          const p = st.palettes.find((x) => x.id === id);
          if (!p) throw "找不到這個色票組";
          if (p.colors.some((c) => c.hex === hex)) throw "這個色票組已經有這個顏色了";
          const r = parseInt(full.slice(0, 2), 16);
          const g = parseInt(full.slice(2, 4), 16);
          const b = parseInt(full.slice(4, 6), 16);
          p.colors.push({ hex, name: String(args.name ?? "").trim(), r, g, b });
          changed("palettes-changed");
          return copy(p);
        }
        case "remove_palette_color": {
          const id = args.paletteId as number;
          const hex = String(args.hex ?? "").trim().toUpperCase();
          const p = st.palettes.find((x) => x.id === id);
          if (p) p.colors = p.colors.filter((c) => c.hex !== hex);
          changed("palettes-changed");
          return;
        }
        case "update_palette_color_name": {
          const id = args.paletteId as number;
          const hex = String(args.hex ?? "").trim().toUpperCase();
          const p = st.palettes.find((x) => x.id === id);
          const sw = p?.colors.find((c) => c.hex === hex);
          if (sw) sw.name = String(args.name ?? "").trim();
          changed("palettes-changed");
          return;
        }
        case "list_notes":
          return copy(st.notes.map((n) => ({ ...n, title: (n.text.split("\n").map((l) => l.trim()).find(Boolean) ?? "") })));
        case "create_note": {
          const id = nextId++;
          st.notes.unshift({ id, text: "", updatedMs: Date.now() });
          changed("notes-changed");
          return id;
        }
        case "update_note": {
          const n = st.notes.find((x) => x.id === args.id);
          if (n) { n.text = String(args.text); n.updatedMs = Date.now(); }
          changed("notes-changed");
          return;
        }
        case "delete_note": st.notes = st.notes.filter((x) => x.id !== args.id); changed("notes-changed"); return;
        case "discard_note_if_blank": {
          const before = st.notes.length;
          st.notes = st.notes.filter((x) => !(x.id === args.id && !x.text.trim()));
          if (st.notes.length !== before) changed("notes-changed");
          return;
        }
        case "reorder_notes": st.notes = reorder(st.notes, args.ids as number[]); changed("notes-changed"); return;
        case "copy_files": return (args.ids as number[]).length;
        case "pin_clip": {
          const i = st.clips.findIndex((c) => c.id === args.id);
          st.pins.push(...st.clips.splice(i, 1));
          changed("clipboard-changed");
          return;
        }
        case "unpin_clip": {
          const i = st.pins.findIndex((c) => c.id === args.id);
          st.clips.unshift(...st.pins.splice(i, 1));
          changed("clipboard-changed");
          return;
        }
        case "add_pin": {
          const text = String(args.text);
          if (!text.trim()) throw "請輸入內容";
          if (st.pins.some((p) => p.text === text)) throw "這段文字已經在釘選裡了";
          st.clips = st.clips.filter((c) => c.text !== text);
          st.pins.push({ id: nextId++, text, copiedMs: Date.now() });
          changed("clipboard-changed");
          return;
        }
        case "update_pin": {
          const id = args.id as number;
          const text = String(args.text);
          if (!text.trim()) throw "請輸入內容";
          if (st.pins.some((p) => p.id !== id && p.text === text)) throw "這段文字已經在釘選裡了";
          const p = st.pins.find((x) => x.id === id);
          if (p) { p.text = text; p.copiedMs = Date.now(); }
          changed("clipboard-changed");
          return;
        }
        case "remove_clip":
          st.clips = st.clips.filter((c) => c.id !== args.id);
          st.pins = st.pins.filter((p) => p.id !== args.id);
          changed("clipboard-changed");
          return;
        case "clear_clips": st.clips = []; changed("clipboard-changed"); return;
        case "clear_files": st.files = []; changed("clipboard-changed"); return;
        case "reorder_pins": st.pins = reorder(st.pins, args.ids as number[]); changed("clipboard-changed"); return;
        case "add_shortcut": {
          const target = String(args.target).trim().replace(/^"(.*)"$/, "$1");
          if (!/^([A-Za-z]:|\\\\|https?:\/\/|www\.)/i.test(target)) throw "請輸入完整路徑(例如 C:\\資料夾 或 \\\\伺服器\\共用),或 http/https 網址";
          const name = String(args.name) || target.split(/[\\/]/).filter(Boolean).pop() || target;
          st.shortcuts.push({ id: nextId++, name, target, kind: /^https?:/i.test(target) ? "url" : "folder" });
          changed("shortcuts-changed");
          return;
        }
        case "update_shortcut": {
          const s = st.shortcuts.find((x) => x.id === args.id);
          if (s) { s.name = String(args.name); s.target = String(args.target); }
          changed("shortcuts-changed");
          return;
        }
        case "remove_shortcut": st.shortcuts = st.shortcuts.filter((x) => x.id !== args.id); changed("shortcuts-changed"); return;
        case "reorder_shortcuts": st.shortcuts = reorder(st.shortcuts, args.ids as number[]); changed("shortcuts-changed"); return;
        default: return 0;
      }
    },
  };
  try { localStorage.setItem("corner-shots.tab", st.tab); } catch { /* ignore */ }
}

export class App {
  constructor(readonly page: Page) {}

  /** 開啟彈出視窗(或 ?view=settings 設定視窗),注入模擬資料 */
  async open(data: MockData = {}, path = "/") {
    const full = {
      tab: data.tab ?? "shots",
      version: data.version ?? "0.7.0",
      shots: data.shots ?? [],
      clipboardEnabled: data.clipboardEnabled ?? true,
      clips: data.clips ?? [],
      pins: data.pins ?? [],
      pinVars: { ...DEFAULT_PIN_VARS, ...(data.pinVars ?? {}) },
      files: data.files ?? [],
      shortcuts: data.shortcuts ?? [],
      notes: data.notes ?? [],
      palettes: data.palettes ?? [],
      settings: { ...DEFAULT_SETTINGS, ...(data.settings ?? {}) },
      dialogResult: data.dialogResult ?? null,
      saveDialogResult: data.saveDialogResult ?? null,
      importResult: data.importResult ?? null,
      editorImage: data.editorImage ?? null,
      pinImage: data.pinImage ?? null,
      cat: { ...DEFAULT_CAT, ...(data.cat ?? {}) },
      fail: data.fail ?? {},
    };
    await this.page.addInitScript(installMock, full);
    await this.page.goto(path);
  }

  /** 模擬後端彈出視窗 */
  async show(closeMode: "leave" | "button" = "leave") {
    await this.emit("popup-shown", { closeMode });
    await expect(this.page.locator("main.panel.is-shown")).toBeVisible();
  }

  emit(event: string, payload: unknown = null) {
    return this.page.evaluate(([e, p]) => (window as any).__mock.emit(e, p), [event, payload] as const);
  }

  /** 前端呼叫過的指令;可用正規表示式過濾 */
  async calls(filter?: RegExp): Promise<string[]> {
    const all: string[] = await this.page.evaluate(() => (window as any).__mock.calls.slice());
    return filter ? all.filter((c) => filter.test(c)) : all;
  }

  /** 按住某一列往上/下拖曳(以列高的倍數),用來測試拖曳排序 */
  async dragRow(selector: string, index: number, rows: number) {
    const box = (await this.page.locator(selector).nth(index).boundingBox())!;
    const x = box.x + 80;
    const y = box.y + box.height / 2;
    await this.page.mouse.move(x, y);
    await this.page.mouse.down();
    const dy = box.height * rows;
    for (let i = 1; i <= 8; i++) await this.page.mouse.move(x, y + (dy * i) / 8);
    await this.page.mouse.up();
  }
}

export const test = base.extend<{ app: App }>({
  app: async ({ page }, use) => {
    await use(new App(page));
  },
});

export { expect };

/** 建立 n 筆測試資料用的小工具 */
export const now = () => Date.now();
