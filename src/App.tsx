import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { groupByDay } from "./lib/group";
import { expandPinVars, hasPinVars } from "./lib/pinVars";
import { NEXT_THEME, THEME_LABEL, loadTheme, resolveDark, saveTheme, type Theme } from "./lib/theme";
import { ClipsView, clipPreviewSrc, isImageClip, matchesClipQuery, type ClipEntry, type ClipList } from "./Clips";
import { FilesView, type FileItem } from "./Files";
import { ContextMenu } from "./ContextMenu";
import { ShortcutsView, type ShortcutItem } from "./Shortcuts";
import { NotesView, type NoteItem } from "./Notes";
import { ToolsView, loadTool, saveTool, MAX_COLORS, MAX_OCRS, type OcrItem, type PaletteItem, type PickedColor, type Tool } from "./Tools";

type Tab = "shots" | "clips" | "pins" | "files" | "shortcuts" | "notes" | "tools";
const TABS: { id: Tab; label: string }[] = [
  { id: "shots", label: "截圖" },
  { id: "clips", label: "剪貼" },
  { id: "pins", label: "釘選" },
  { id: "files", label: "檔案" },
  { id: "shortcuts", label: "捷徑" },
  { id: "notes", label: "便條" },
  { id: "tools", label: "工具" },
];
const TAB_KEY = "corner-shots.tab";
const loadTab = (): Tab => {
  try {
    const t = localStorage.getItem(TAB_KEY);
    return t === "clips" || t === "pins" || t === "files" || t === "shortcuts" || t === "notes" || t === "tools" ? t : "shots";
  } catch { return "shots"; }
};
const SEARCH_HINT: Record<Tab, string> = { shots: "搜尋檔名", clips: "搜尋文字或圖片", pins: "搜尋釘選", files: "搜尋檔名或資料夾", shortcuts: "搜尋捷徑", notes: "搜尋便條", tools: "" };

/** 主題按鈕的圖示:跟隨系統(半圓)、深色(月亮)、淺色(太陽) */
function ThemeIcon({ theme }: { theme: Theme }) {
  const p = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" as const };
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      {theme === "auto" && (<><circle cx="8" cy="8" r="5.5" {...p} /><path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor" /></>)}
      {theme === "dark" && <path d="M13 9.6A5.5 5.5 0 1 1 6.4 3a4.5 4.5 0 0 0 6.6 6.6z" {...p} />}
      {theme === "light" && (<><circle cx="8" cy="8" r="2.8" {...p} /><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1" {...p} /></>)}
    </svg>
  );
}
type Preview = { kind: "shot"; item: ShotItem } | { kind: "clip"; entry: ClipEntry; pinned: boolean } | null;

interface ShotItem { id: string; path: string; name: string; modifiedMs: number }
interface ListResult { folder: string; exists: boolean; items: ShotItem[] }

/** 縮圖由 Rust 的 thumb 協定提供;`.l` 後綴為 hover 預覽用的大圖。皆為縮小版 JPEG,不載入原圖 */
const thumbSrc = (id: string) => convertFileSrc(id, "thumb");
const previewSrc = (id: string) => convertFileSrc(`${id}.l`, "thumb");

type Feedback = "idle" | "image" | "path" | "error";
const FEEDBACK_TEXT: Record<Feedback, string> = { idle: "", image: "已複製圖片", path: "已複製路徑", error: "複製失敗" };
/** 滑鼠按下後移動超過此距離就視為拖曳 */
const DRAG_THRESHOLD = 6;
const PREVIEW_DELAY = 450;

interface ThumbProps {
  item: ShotItem;
  index: number;
  /** 複製後是否自動收起視窗(「滑鼠移開即關」模式) */
  autoClose: boolean;
  onAutoHide: (ms: number) => void;
  onHover: (item: ShotItem | null) => void;
  onMenu: (item: ShotItem, x: number, y: number) => void;
}

type CloseMode = "leave" | "button";

function Thumb({ item, index, autoClose, onAutoHide, onHover, onMenu }: ThumbProps) {
  const [attempt, setAttempt] = useState(0);
  const [feedback, setFeedback] = useState<Feedback>("idle");
  const down = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const timer = useRef<number>();
  const feedbackTimer = useRef<number>();

  useEffect(() => () => { clearTimeout(timer.current); clearTimeout(feedbackTimer.current); }, []);

  const flash = (f: Feedback) => {
    setFeedback(f);
    clearTimeout(feedbackTimer.current);
    feedbackTimer.current = window.setTimeout(() => setFeedback("idle"), 1200);
  };

  const cancelHover = () => { clearTimeout(timer.current); onHover(null); };

  const onClick = async (e: React.MouseEvent) => {
    if (dragged.current) { dragged.current = false; return; } // 拖曳結束不算點擊
    cancelHover();
    const asPath = e.shiftKey; // Shift+點擊:複製路徑
    try {
      await invoke(asPath ? "copy_path" : "copy_image", { id: item.id });
      flash(asPath ? "path" : "image");
      // 「按 × 關閉」模式不自動收起,方便連續複製
      if (!asPath && autoClose) onAutoHide(700);
    } catch {
      flash("error");
    }
  };

  const onMouseMove = (e: React.MouseEvent) => {
    const d = down.current;
    if (!d || dragged.current) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > DRAG_THRESHOLD) {
      dragged.current = true;
      down.current = null;
      cancelHover();
      invoke("start_drag", { id: item.id }).catch(() => flash("error"));
    }
  };

  return (
    <figure
      className={`thumb ${feedback !== "idle" ? "has-feedback" : ""} ${feedback === "error" ? "is-error" : ""}`}
      style={{ animationDelay: `${Math.min(index, 11) * 22}ms` }}
      title={`${item.name}\n點擊複製圖片 · Shift+點擊複製路徑 · 拖曳到其他程式`}
      onMouseDown={(e) => { if (e.button === 0) { down.current = { x: e.clientX, y: e.clientY }; dragged.current = false; cancelHover(); } }}
      onMouseUp={() => { down.current = null; }}
      onMouseEnter={() => { timer.current = window.setTimeout(() => onHover(item), PREVIEW_DELAY); }}
      onMouseLeave={() => { down.current = null; cancelHover(); }}
      onMouseMove={onMouseMove}
      onClick={onClick}
      onContextMenu={(e) => { e.preventDefault(); cancelHover(); onMenu(item, e.clientX, e.clientY); }}
    >
      <img
        // 檔案可能還在寫入,失敗時重試一次
        key={attempt}
        src={thumbSrc(item.id)}
        alt={item.name}
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => attempt < 1 && setTimeout(() => setAttempt(attempt + 1), 800)}
      />
      <figcaption className="feedback">{FEEDBACK_TEXT[feedback]}</figcaption>
    </figure>
  );
}

export default function App() {
  const [shown, setShown] = useState(false);
  // 視窗隱藏後清掉清單,釋放縮圖;下次彈出再載入
  const [data, setData] = useState<ListResult | null>(null);
  const [query, setQuery] = useState("");
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const [glass, setGlass] = useState(false); // 原生毛玻璃是否可用
  const glassRef = useRef(false);
  glassRef.current = glass;
  const [preview, setPreview] = useState<Preview>(null);
  const [tab, setTab] = useState<Tab>(loadTab);
  const [tool, setTool] = useState<Tool>(loadTool);
  const [colors, setColors] = useState<PickedColor[]>([]);
  const [ocrs, setOcrs] = useState<OcrItem[]>([]);
  const [toolBusy, setToolBusy] = useState(false);
  const toolNextId = useRef(1);
  const [editingNote, setEditingNote] = useState(false);
  const [closeMode, setCloseMode] = useState<CloseMode>("leave");
  const [shotMenu, setShotMenu] = useState<{ item: ShotItem; x: number; y: number } | null>(null);
  const [clips, setClips] = useState<ClipList | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const clearTimer = useRef<number>();
  const autoHideTimer = useRef<number>();
  const [toast, setToast] = useState<{ msg: string; kind: "info" | "error" } | null>(null);
  const toastTimer = useRef<number>();
  const showToast = useCallback((msg: string, kind: "info" | "error" = "error") => {
    setToast({ msg, kind });
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

  // 複製後的延遲自動收起:統一管理計時器,視窗重新彈出/收起/切分頁時取消,避免舊計時器誤關新視窗
  const cancelAutoHide = useCallback(() => clearTimeout(autoHideTimer.current), []);
  const scheduleAutoHide = useCallback((ms: number) => {
    clearTimeout(autoHideTimer.current);
    autoHideTimer.current = window.setTimeout(() => invoke("hide_popup"), ms);
  }, []);

  useEffect(() => () => {
    clearTimeout(clearTimer.current);
    clearTimeout(autoHideTimer.current);
    clearTimeout(toastTimer.current);
  }, []);

  const reload = useCallback(() => {
    invoke<ListResult>("list_screenshots").then(setData).catch(() => setData(null));
  }, []);
  const [files, setFiles] = useState<FileItem[] | null>(null);
  const [shortcuts, setShortcuts] = useState<ShortcutItem[] | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const [notes, setNotes] = useState<NoteItem[] | null>(null);
  const [palettes, setPalettes] = useState<PaletteItem[] | null>(null);
  const reloadNotes = useCallback(() => {
    invoke<NoteItem[]>("list_notes").then(setNotes).catch(() => setNotes(null));
  }, []);
  const reloadPalettes = useCallback(() => {
    invoke<PaletteItem[]>("list_palettes").then(setPalettes).catch(() => setPalettes(null));
  }, []);
  const reloadShortcuts = useCallback(() => {
    invoke<ShortcutItem[]>("list_shortcuts").then(setShortcuts).catch(() => setShortcuts(null));
  }, []);
  const reloadClips = useCallback(() => {
    invoke<ClipList>("list_clipboard").then(setClips).catch(() => setClips(null));
    invoke<FileItem[]>("list_files").then(setFiles).catch(() => setFiles(null));
  }, []);

  const switchTab = useCallback((t: Tab) => {
    setTab(t);
    setEditingNote(false);
    setPreview(null);
    clearTimeout(clearTimer.current);
    setConfirmClear(false);
    cancelAutoHide();
    try { localStorage.setItem(TAB_KEY, t); } catch { /* 無法儲存時只影響下次預設分頁 */ }
  }, [cancelAutoHide]);

  const selectTool = useCallback((t: Tool) => {
    setTool(t);
    saveTool(t);
  }, []);

  const pickScreenColor = useCallback(() => {
    setToolBusy(true);
    invoke("pick_screen_color").catch((e) => { setToolBusy(false); showToast(String(e)); });
  }, [showToast]);

  const pickScreenOcr = useCallback(() => {
    setToolBusy(true);
    invoke("pick_screen_ocr").catch((e) => { setToolBusy(false); showToast(String(e)); });
  }, [showToast]);

  const launchScreenshot = useCallback(() => {
    if (toolBusy) return;
    setToolBusy(true);
    setPreview(null);
    cancelAutoHide();
    invoke("launch_screenshot")
      .catch((e) => showToast(String(e)))
      .finally(() => setToolBusy(false));
  }, [toolBusy, cancelAutoHide, showToast]);

  // 清除全部:按一次進入確認狀態,3 秒內再按一次才清除(不搶焦點的視窗無法使用系統確認對話框)
  const clearClips = () => {
    clearTimeout(clearTimer.current);
    if (!confirmClear) {
      setConfirmClear(true);
      clearTimer.current = window.setTimeout(() => setConfirmClear(false), 3000);
      return;
    }
    setConfirmClear(false);
    invoke(tab === "files" ? "clear_files" : "clear_clips");
  };

  // 截圖右鍵選單的動作
  const shotAction = async (cmd: string, id: string, done?: string) => {
    try {
      await invoke(cmd, { id });
      if (done) showToast(done, "info");
      // 複製類動作在「移開即關」模式下跟點擊縮圖一樣自動收起;開啟類動作由後端收起
      if ((cmd === "copy_image" || cmd === "copy_path") && closeMode === "leave") scheduleAutoHide(700);
      if (cmd === "trash_shot") reload();
    } catch (e) {
      showToast(String(e));
    }
  };

  // 主題:套用到 <html>,並同步毛玻璃染色
  useEffect(() => {
    const apply = () => {
      const dark = resolveDark(theme);
      document.documentElement.dataset.theme = dark ? "dark" : "light";
      invoke<boolean>("set_vibrancy", { dark }).then(setGlass).catch(() => setGlass(false));
    };
    apply();
    saveTheme(theme);
    if (theme !== "auto") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);

  useEffect(() => {
    let hideTimer: number | undefined;
    const subs = [
      listen<{ closeMode?: CloseMode }>("popup-shown", (e) => {
        clearTimeout(hideTimer);
        cancelAutoHide();
        setToolBusy(false);
        setCloseMode(e.payload?.closeMode === "button" ? "button" : "leave");
        // 啟動時視窗尚未顯示過,套用毛玻璃可能失敗;彈出時若仍不可用就重試
        if (!glassRef.current) {
          invoke<boolean>("set_vibrancy", { dark: resolveDark(themeRef.current) }).then(setGlass).catch(() => {});
        }
        reload();
        reloadClips();
        reloadShortcuts();
        reloadNotes();
        reloadPalettes();
        setShown(true);
      }),
      listen("popup-hiding", () => {
        setShown(false);
        setEditingNote(false);
        setPreview(null);
        clearTimeout(clearTimer.current);
        setConfirmClear(false);
        cancelAutoHide();
        setShotMenu(null);
        hideTimer = window.setTimeout(() => { setData(null); setClips(null); setFiles(null); setShortcuts(null); setNotes(null); setPalettes(null); setQuery(""); }, 300);
      }),
      listen("screenshots-changed", () => setShown((s) => { if (s) reload(); return s; })),
      listen("clipboard-changed", () => setShown((s) => { if (s) reloadClips(); return s; })),
      listen("shortcuts-changed", () => setShown((s) => { if (s) reloadShortcuts(); return s; })),
      listen("notes-changed", () => setShown((s) => { if (s) reloadNotes(); return s; })),
      listen("palettes-changed", () => setShown((s) => { if (s) reloadPalettes(); return s; })),
      // 取色/取字可由全域快捷鍵在任何分頁觸發,因此統一在主元件監聽並切到對應工具檢視結果
      listen<{ hex: string; r: number; g: number; b: number }>("color-picked", (e) => {
        const c = { ...e.payload, id: toolNextId.current++ };
        setColors((cs) => [c, ...cs.filter((x) => x.hex !== c.hex)].slice(0, MAX_COLORS));
        selectTool("color");
        switchTab("tools");
        showToast(`已複製 ${c.hex}`, "info");
      }),
      listen<string>("color-pick-failed", (e) => {
        selectTool("color");
        switchTab("tools");
        showToast(String(e.payload));
      }),
      listen<{ text: string }>("ocr-picked", (e) => {
        const text = e.payload.text;
        const item = { id: toolNextId.current++, text };
        setOcrs((xs) => [item, ...xs.filter((x) => x.text !== text)].slice(0, MAX_OCRS));
        selectTool("ocr");
        switchTab("tools");
        showToast(`已複製辨識文字(${[...text].length} 字)`, "info");
      }),
      listen<string>("ocr-failed", (e) => {
        selectTool("ocr");
        switchTab("tools");
        showToast(String(e.payload));
      }),
    ];
    return () => { clearTimeout(hideTimer); subs.forEach((s) => s.then((f) => f())); };
  }, [reload, reloadClips, reloadShortcuts, reloadNotes, reloadPalettes, cancelAutoHide, selectTool, switchTab, showToast]);

  // 從檔案總管把資料夾/檔案拖進「捷徑」分頁即新增(其他分頁不處理)
  const tabRef = useRef(tab);
  tabRef.current = tab;
  useEffect(() => {
    const subs = [
      listen("tauri://drag-enter", () => { if (tabRef.current === "shortcuts") setDropActive(true); }),
      listen("tauri://drag-leave", () => setDropActive(false)),
      listen<{ paths?: string[] }>("tauri://drag-drop", async (e) => {
        setDropActive(false);
        if (tabRef.current !== "shortcuts") return;
        const paths = e.payload?.paths ?? [];
        let added = 0;
        let lastError = "";
        for (const target of paths) {
          try { await invoke("add_shortcut", { name: "", target }); added++; } catch (err) { lastError = String(err); }
        }
        if (added > 0) showToast(`已新增 ${added} 個捷徑`, "info");
        else if (lastError) showToast(lastError);
      }),
    ];
    return () => { subs.forEach((s) => s.then((f) => f())); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const q = query.trim().toLowerCase();
  const groups = useMemo(() => {
    const items = (data?.items ?? []).filter((i) => !q || i.name.toLowerCase().includes(q));
    return groupByDay(items);
  }, [data, q]);
  const total = groups.reduce((n, g) => n + g.items.length, 0);

  // 所有分頁在搜尋時統一顯示符合的筆數
  const countText = useMemo(() => {
    if (tab === "shots") return data?.exists ? `${total} 張` : "";
    if (tab === "clips") return clips?.enabled ? `${clips.items.filter((c) => matchesClipQuery(c, q)).length} 筆` : "";
    if (tab === "pins") return clips ? `${clips.pins.filter((c) => !q || c.text.toLowerCase().includes(q)).length} 筆` : "";
    if (tab === "files") return clips?.enabled && files ? `${files.filter((f) => !q || f.name.toLowerCase().includes(q) || f.dir.toLowerCase().includes(q)).length} 個` : "";
    if (tab === "shortcuts") return shortcuts ? `${shortcuts.filter((s) => !q || s.name.toLowerCase().includes(q) || s.target.toLowerCase().includes(q)).length} 個` : "";
    if (tab === "notes") return notes ? `${notes.filter((n) => !q || n.text.toLowerCase().includes(q)).length} 張` : "";
    return "";
  }, [tab, data, total, clips, files, shortcuts, notes, q]);

  // 搜尋框需要鍵盤:暫時允許取得焦點,並暫停自動收起
  // 固定同一個函式：子元件會把它放進 effect 相依，每次重繪都換新會讓貓咪重新載入、輸入框失去焦點狀態
  const searchFocus = useCallback((on: boolean) => {
    invoke("set_popup_focusable", { focusable: on });
    invoke("set_popup_hold", { hold: on });
  }, []);

  let index = 0;
  return (
    <main className={`panel ${shown ? "is-shown" : ""} ${glass ? "is-glass" : ""}`}>
      <header>
        <div className="tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""} onClick={() => switchTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
        <button className="icon-btn" onClick={() => setTheme(NEXT_THEME[theme])} title={`主題:${THEME_LABEL[theme]}(點擊切換)`} aria-label={`主題:${THEME_LABEL[theme]}`}>
          <ThemeIcon theme={theme} />
        </button>
        {closeMode === "button" && (
          <button className="close-btn" onClick={() => invoke("hide_popup")} title="關閉" aria-label="關閉">
            <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
              <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        )}
      </header>
      {tab !== "tools" && !(tab === "notes" && editingNote) && (
      <div className="search-row">
      <label className="search">
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <circle cx="6.5" cy="6.5" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M10 10l4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <input
          value={query}
          placeholder={SEARCH_HINT[tab]}
          spellCheck={false}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => searchFocus(true)}
          onBlur={() => searchFocus(false)}
          onKeyDown={(e) => { if (e.key === "Escape") { setQuery(""); (e.target as HTMLInputElement).blur(); invoke("hide_popup"); } }}
        />
      </label>
        <span className="count">{countText}</span>
        {tab === "shots" && (
          <button
            type="button"
            className="theme-btn shot-cap-btn"
            disabled={toolBusy}
            onClick={launchScreenshot}
            title="啟動 Windows 內建截圖工具 (Win+Shift+S)"
            aria-label="啟動內建截圖"
          >
            <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
              <path d="M2.5 5.5V3.5a1 1 0 0 1 1-1h2M10.5 2.5h2a1 1 0 0 1 1 1v2M13.5 10.5v2a1 1 0 0 1-1 1h-2M5.5 13.5h-2a1 1 0 0 1-1-1v-2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              <circle cx="8" cy="8" r="2.1" fill="none" stroke="currentColor" strokeWidth="1.5" />
            </svg>
            <span>截圖</span>
          </button>
        )}
        {((tab === "clips" && !!clips?.items.length) || (tab === "files" && !!files?.length)) && (
          <button
            className={`theme-btn ${confirmClear ? "danger" : ""}`}
            onClick={clearClips}
            title={tab === "files" ? "清空檔案清單(不會刪除任何檔案)" : "清除剪貼簿歷史(「釘選」分頁的內容會保留)"}
          >
            {confirmClear ? "確定清除?" : "清除"}
          </button>
        )}
      </div>
      )}

      {tab === "shots" && data && !data.exists && <p className="hint">找不到資料夾<br /><code>{data.folder}</code></p>}
      {tab === "shots" && data?.exists && data.items.length === 0 && <p className="hint">資料夾內還沒有圖片</p>}
      {tab === "shots" && data?.exists && data.items.length > 0 && total === 0 && <p className="hint">沒有符合「{query}」的截圖</p>}

      <div className="scroll" key={tab} onScroll={() => setPreview(null)}>
        {tab === "shots"
          ? groups.map((g) => (
              <section key={g.key}>
                <h2>{g.label}</h2>
                <div className="grid">
                  {g.items.map((it) => (
                    <Thumb
                      key={it.id} item={it} index={index++} autoClose={closeMode === "leave"}
                      onAutoHide={scheduleAutoHide}
                      onHover={(i) => setPreview(i ? { kind: "shot", item: i } : null)}
                      onMenu={(item, x, y) => setShotMenu({ item, x, y })}
                    />
                  ))}
                </div>
              </section>
            ))
          : tab === "tools" ? (
            <ToolsView
              active={shown}
              tool={tool}
              onSelectTool={selectTool}
              colors={colors}
              onClearColors={() => setColors([])}
              palettes={palettes}
              ocrs={ocrs}
              onClearOcrs={() => setOcrs([])}
              busy={toolBusy}
              onPickColor={pickScreenColor}
              onPickOcr={pickScreenOcr}
              onToast={showToast}
              onInputFocus={searchFocus}
            />
          ) : tab === "notes" ? (
            <NotesView data={notes} query={query} onToast={showToast} onInputFocus={searchFocus} onEditingChange={setEditingNote} />
          ) : tab === "shortcuts" ? (
            <ShortcutsView data={shortcuts} query={query} dropActive={dropActive} onToast={showToast} onInputFocus={searchFocus} />
          ) : tab === "files" ? (
            <FilesView data={files} enabled={!!clips?.enabled} query={query} autoClose={closeMode === "leave"} onAutoHide={scheduleAutoHide} onToast={showToast} />
          ) : (
            <ClipsView
              mode={tab === "pins" ? "pins" : "history"}
              data={clips}
              query={query}
              autoClose={closeMode === "leave"}
              onAutoHide={scheduleAutoHide}
              onToast={showToast}
              onHover={(c) => setPreview(c ? { kind: "clip", entry: c, pinned: tab === "pins" } : null)}
              onInputFocus={searchFocus}
            />
          )}
      </div>

      {shotMenu && (
        <ContextMenu
          x={shotMenu.x}
          y={shotMenu.y}
          onClose={() => setShotMenu(null)}
          items={[
            { label: "複製圖片", hint: "點擊", onSelect: () => shotAction("copy_image", shotMenu.item.id, "已複製圖片") },
            { label: "複製路徑", hint: "Shift+點擊", onSelect: () => shotAction("copy_path", shotMenu.item.id, "已複製路徑") },
            {
              label: "標註與美化…",
              separatorBefore: true,
              onSelect: () => {
                invoke("open_image_editor", { source: "shot", id: shotMenu.item.id }).catch((e) => showToast(String(e)));
              },
            },
            {
              label: "釘選到螢幕最上層",
              onSelect: () => {
                invoke("pin_image", { source: "shot", id: shotMenu.item.id }).catch((e) => showToast(String(e)));
              },
            },
            { label: "開啟檔案位置", separatorBefore: true, onSelect: () => shotAction("reveal_shot", shotMenu.item.id) },
            { label: "用預設程式開啟", onSelect: () => shotAction("open_shot", shotMenu.item.id) },
            {
              label: "刪除到資源回收筒", confirm: "再按一次確認刪除", separatorBefore: true,
              onSelect: () => shotAction("trash_shot", shotMenu.item.id, "已移到資源回收筒"),
            },
          ]}
        />
      )}

      <div className={`toast ${toast ? "is-open" : ""} ${toast?.kind === "info" ? "is-info" : ""}`} role="status">{toast?.msg}</div>

      <div className={`preview ${preview ? "is-open" : ""}`} aria-hidden={!preview}>
        {preview?.kind === "shot" && (
          <>
            <img src={previewSrc(preview.item.id)} alt="" draggable={false} />
            <div className="preview-name">{preview.item.name}</div>
          </>
        )}
        {preview?.kind === "clip" && (isImageClip(preview.entry) ? (
          <>
            <img src={clipPreviewSrc(preview.entry.id)} alt="" draggable={false} />
            <div className="preview-name">
              {preview.entry.width && preview.entry.height ? `剪貼簿圖片 · ${preview.entry.width} × ${preview.entry.height}` : "剪貼簿圖片"}
            </div>
          </>
        ) : (() => {
          const isDynamic = preview.pinned && hasPinVars(preview.entry.text);
          const shownText = isDynamic ? expandPinVars(preview.entry.text, clips?.pinVars) : preview.entry.text;
          return (
            <>
              <pre className="preview-text">{shownText.slice(0, 4000)}</pre>
              <div className="preview-name">
                {isDynamic ? `動態變數預覽 · ${shownText.length.toLocaleString()} 字` : `${preview.entry.text.length.toLocaleString()} 字`}
              </div>
            </>
          );
        })())}
      </div>
    </main>
  );
}
