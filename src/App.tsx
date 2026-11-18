import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { groupByDay } from "./lib/group";
import { NEXT_THEME, THEME_LABEL, loadTheme, resolveDark, saveTheme, type Theme } from "./lib/theme";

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
  onHover: (item: ShotItem | null) => void;
}

function Thumb({ item, index, onHover }: ThumbProps) {
  const [attempt, setAttempt] = useState(0);
  const [feedback, setFeedback] = useState<Feedback>("idle");
  const down = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const timer = useRef<number>();

  useEffect(() => () => clearTimeout(timer.current), []);

  const flash = (f: Feedback) => {
    setFeedback(f);
    window.setTimeout(() => setFeedback("idle"), 1200);
  };

  const cancelHover = () => { clearTimeout(timer.current); onHover(null); };

  const onClick = async (e: React.MouseEvent) => {
    if (dragged.current) { dragged.current = false; return; } // 拖曳結束不算點擊
    cancelHover();
    const asPath = e.shiftKey; // Shift+點擊:複製路徑
    try {
      await invoke(asPath ? "copy_path" : "copy_image", { id: item.id });
      flash(asPath ? "path" : "image");
      if (!asPath) window.setTimeout(() => invoke("hide_popup"), 700);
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
  const [glass, setGlass] = useState(false); // 原生毛玻璃是否可用
  const glassRef = useRef(false);
  glassRef.current = glass;
  const [preview, setPreview] = useState<ShotItem | null>(null);

  const reload = useCallback(() => {
    invoke<ListResult>("list_screenshots").then(setData).catch(() => setData(null));
  }, []);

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
      listen("popup-shown", () => {
        clearTimeout(hideTimer);
        // 啟動時視窗尚未顯示過,套用毛玻璃可能失敗;彈出時若仍不可用就重試
        if (!glassRef.current) {
          invoke<boolean>("set_vibrancy", { dark: resolveDark(theme) }).then(setGlass).catch(() => {});
        }
        reload();
        setShown(true);
      }),
      listen("popup-hiding", () => {
        setShown(false);
        setPreview(null);
        hideTimer = window.setTimeout(() => { setData(null); setQuery(""); }, 300);
      }),
      listen("screenshots-changed", () => setShown((s) => { if (s) reload(); return s; })),
    ];
    return () => { clearTimeout(hideTimer); subs.forEach((s) => s.then((f) => f())); };
  }, [reload, theme]);

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const items = (data?.items ?? []).filter((i) => !q || i.name.toLowerCase().includes(q));
    return groupByDay(items);
  }, [data, query]);
  const total = groups.reduce((n, g) => n + g.items.length, 0);

  // 搜尋框需要鍵盤:暫時允許取得焦點,並暫停自動收起
  const searchFocus = (on: boolean) => {
    invoke("set_popup_focusable", { focusable: on });
    invoke("set_popup_hold", { hold: on });
  };

  let index = 0;
  return (
    <main className={`panel ${shown ? "is-shown" : ""} ${glass ? "is-glass" : ""}`}>
      <header>
        <h1>截圖</h1>
        <span className="count">{data?.exists ? `${total} 張` : ""}</span>
        <button className="theme-btn" onClick={() => setTheme(NEXT_THEME[theme])} title="切換主題">
          {THEME_LABEL[theme]}
        </button>
      </header>
      <label className="search">
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <circle cx="6.5" cy="6.5" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M10 10l4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <input
          value={query}
          placeholder="搜尋檔名"
          spellCheck={false}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => searchFocus(true)}
          onBlur={() => searchFocus(false)}
          onKeyDown={(e) => { if (e.key === "Escape") { setQuery(""); (e.target as HTMLInputElement).blur(); invoke("hide_popup"); } }}
        />
      </label>

      {data && !data.exists && <p className="hint">找不到資料夾<br /><code>{data.folder}</code></p>}
      {data?.exists && data.items.length === 0 && <p className="hint">資料夾內還沒有圖片</p>}
      {data?.exists && data.items.length > 0 && total === 0 && <p className="hint">沒有符合「{query}」的截圖</p>}

      <div className="scroll" onScroll={() => setPreview(null)}>
        {groups.map((g) => (
          <section key={g.key}>
            <h2>{g.label}</h2>
            <div className="grid">
              {g.items.map((it) => <Thumb key={it.id} item={it} index={index++} onHover={setPreview} />)}
            </div>
          </section>
        ))}
      </div>

      <div className={`preview ${preview ? "is-open" : ""}`} aria-hidden={!preview}>
        {preview && (
          <>
            <img src={previewSrc(preview.id)} alt="" draggable={false} />
            <div className="preview-name">{preview.name}</div>
          </>
        )}
      </div>
    </main>
  );
}
