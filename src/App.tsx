import { useCallback, useEffect, useRef, useState } from "react";
import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

interface ShotItem { id: string; path: string; name: string; modifiedMs: number }
interface ListResult { folder: string; exists: boolean; items: ShotItem[] }

/** 縮圖由 Rust 的 thumb 協定提供(縮小版 JPEG,不載入原圖) */
const thumbSrc = (id: string) => convertFileSrc(id, "thumb");

type Feedback = "idle" | "image" | "path" | "error";
const FEEDBACK_TEXT: Record<Feedback, string> = { idle: "", image: "已複製圖片", path: "已複製路徑", error: "複製失敗" };
/** 滑鼠按下後移動超過此距離就視為拖曳 */
const DRAG_THRESHOLD = 6;

function Thumb({ item }: { item: ShotItem }) {
  const [attempt, setAttempt] = useState(0);
  const [feedback, setFeedback] = useState<Feedback>("idle");
  const down = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);

  const flash = (f: Feedback) => {
    setFeedback(f);
    window.setTimeout(() => setFeedback("idle"), 1200);
  };

  const onClick = async (e: React.MouseEvent) => {
    if (dragged.current) { dragged.current = false; return; } // 拖曳結束不算點擊
    const asPath = e.shiftKey; // Shift+點擊:複製路徑
    try {
      await invoke(asPath ? "copy_path" : "copy_image", { id: item.id });
      flash(asPath ? "path" : "image");
      // 讓使用者看到回饋後收起,以便直接貼上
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
      invoke("start_drag", { id: item.id }).catch(() => flash("error"));
    }
  };

  return (
    <figure
      className={`thumb ${feedback !== "idle" ? "has-feedback" : ""} ${feedback === "error" ? "is-error" : ""}`}
      title={`${item.name}\n點擊複製圖片 · Shift+點擊複製路徑 · 拖曳到其他程式`}
      onMouseDown={(e) => { if (e.button === 0) { down.current = { x: e.clientX, y: e.clientY }; dragged.current = false; } }}
      onMouseUp={() => { down.current = null; }}
      onMouseLeave={() => { down.current = null; }}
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

  const reload = useCallback(() => {
    invoke<ListResult>("list_screenshots").then(setData).catch(() => setData(null));
  }, []);

  useEffect(() => {
    let hideTimer: number | undefined;
    const subs = [
      listen("popup-shown", () => {
        clearTimeout(hideTimer);
        reload();
        setShown(true);
      }),
      listen("popup-hiding", () => {
        setShown(false);
        hideTimer = window.setTimeout(() => setData(null), 300);
      }),
      listen("screenshots-changed", () => setShown((s) => { if (s) reload(); return s; })),
    ];
    return () => { clearTimeout(hideTimer); subs.forEach((s) => s.then((f) => f())); };
  }, [reload]);

  return (
    <main className={`panel ${shown ? "is-shown" : ""}`}>
      <header><h1>截圖</h1>{data?.exists && <span>{data.items.length} 張</span>}</header>
      {data && !data.exists && <p className="hint">找不到資料夾<br /><code>{data.folder}</code></p>}
      {data?.exists && data.items.length === 0 && <p className="hint">資料夾內還沒有圖片</p>}
      <div className="grid">
        {data?.items.map((it) => <Thumb key={it.id} item={it} />)}
      </div>
    </main>
  );
}
