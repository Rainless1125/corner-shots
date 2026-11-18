import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { groupByDay } from "./lib/group";

export interface ClipEntry { id: number; text: string; copiedMs: number }
export interface ClipList { enabled: boolean; items: ClipEntry[] }

/** 清單中每筆最多顯示的字數(完整內容在 hover 預覽) */
const SHOW_CHARS = 280;
const PREVIEW_DELAY = 500;

const hhmm = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** 內容是否長到清單裡顯示不完,才需要 hover 預覽 */
export const isLong = (text: string) => text.length > SHOW_CHARS || text.split("\n").length > 3;

interface ItemProps { entry: ClipEntry; index: number; onHover: (e: ClipEntry | null) => void }

type Feedback = "idle" | "copied" | "error";

function ClipItem({ entry, index, onHover }: ItemProps) {
  const [feedback, setFeedback] = useState<Feedback>("idle");
  const timer = useRef<number>();
  useEffect(() => () => clearTimeout(timer.current), []);

  const cancelHover = () => { clearTimeout(timer.current); onHover(null); };

  // 點擊:放回剪貼簿,顯示回饋後收起視窗(與點選截圖的行為一致),由使用者自行 Ctrl+V 貼上
  const copy = async () => {
    cancelHover();
    try {
      await invoke("copy_clip", { id: entry.id });
      setFeedback("copied");
      window.setTimeout(() => invoke("hide_popup"), 700);
    } catch {
      setFeedback("error");
    }
    window.setTimeout(() => setFeedback("idle"), 1200);
  };

  const remove = (e: React.MouseEvent) => {
    e.stopPropagation();
    cancelHover();
    invoke("remove_clip", { id: entry.id });
  };

  return (
    <div
      className={`clip ${feedback !== "idle" ? "has-feedback" : ""} ${feedback === "error" ? "is-error" : ""}`}
      style={{ animationDelay: `${Math.min(index, 11) * 18}ms` }}
      title="點擊複製"
      onClick={copy}
      onMouseEnter={() => { if (isLong(entry.text)) timer.current = window.setTimeout(() => onHover(entry), PREVIEW_DELAY); }}
      onMouseLeave={cancelHover}
    >
      <div className="clip-text">{entry.text.slice(0, SHOW_CHARS)}</div>
      <div className="clip-meta">
        <span>{hhmm(entry.copiedMs)}</span>
        {entry.text.length > SHOW_CHARS && <span>{entry.text.length.toLocaleString()} 字</span>}
      </div>
      <div className="feedback">{feedback === "copied" ? "已複製" : feedback === "error" ? "複製失敗" : ""}</div>
      <button className="clip-del" title="刪除這筆" aria-label="刪除這筆" onClick={remove}>×</button>
    </div>
  );
}

interface ViewProps { data: ClipList | null; query: string; onHover: (e: ClipEntry | null) => void }

export function ClipsView({ data, query, onHover }: ViewProps) {
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const items = (data?.items ?? []).filter((c) => !q || c.text.toLowerCase().includes(q));
    return groupByDay(items.map((c) => ({ ...c, modifiedMs: c.copiedMs })));
  }, [data, query]);

  if (!data) return null;
  if (!data.enabled) return <p className="hint">剪貼簿歷史已關閉。<br />可在系統匣 → 設定 開啟。</p>;
  if (data.items.length === 0)
    return <p className="hint">還沒有複製過文字。<br />複製的文字會出現在這裡,只保存在記憶體中,結束程式就會清空。</p>;
  if (groups.length === 0) return <p className="hint">沒有符合「{query}」的內容</p>;

  let index = 0;
  return (
    <>
      {groups.map((g) => (
        <section key={g.key}>
          <h2>{g.label}</h2>
          <div className="clip-list">
            {g.items.map((c) => <ClipItem key={c.id} entry={c} index={index++} onHover={onHover} />)}
          </div>
        </section>
      ))}
    </>
  );
}
