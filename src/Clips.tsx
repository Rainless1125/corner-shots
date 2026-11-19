import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { groupByDay } from "./lib/group";

export interface ClipEntry { id: number; text: string; copiedMs: number }
export interface ClipList { enabled: boolean; pins: ClipEntry[]; items: ClipEntry[] }

/** 清單中每筆最多顯示的字數(完整內容在 hover 預覽) */
const SHOW_CHARS = 280;
const PREVIEW_DELAY = 500;

const hhmm = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** 內容是否長到清單裡顯示不完,才需要 hover 預覽 */
export const isLong = (text: string) => text.length > SHOW_CHARS || text.split("\n").length > 3;

interface ItemProps {
  entry: ClipEntry;
  index: number;
  pinned: boolean;
  onHover: (e: ClipEntry | null) => void;
  onError: (msg: string) => void;
}

/** 星形圖示:實心表示已釘選 */
function Star({ filled }: { filled: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path
        d="M8 1.6l1.95 3.95 4.36.63-3.16 3.08.75 4.34L8 11.55l-3.9 2.05.75-4.34L1.69 6.18l4.36-.63z"
        fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"
      />
    </svg>
  );
}

type Feedback = "idle" | "copied" | "error";

function ClipItem({ entry, index, pinned, onHover, onError }: ItemProps) {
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
    invoke("remove_clip", { id: entry.id }).catch((err) => onError(String(err)));
  };

  // 釘選 / 取消釘選:釘選的項目會存到 data\pins.json
  const togglePin = (e: React.MouseEvent) => {
    e.stopPropagation();
    cancelHover();
    invoke(pinned ? "unpin_clip" : "pin_clip", { id: entry.id }).catch((err) => onError(String(err)));
  };

  return (
    <div
      className={`clip ${pinned ? "is-pinned" : ""} ${feedback !== "idle" ? "has-feedback" : ""} ${feedback === "error" ? "is-error" : ""}`}
      style={{ animationDelay: `${Math.min(index, 11) * 18}ms` }}
      title="點擊複製"
      onClick={copy}
      onMouseEnter={() => { if (isLong(entry.text)) timer.current = window.setTimeout(() => onHover(entry), PREVIEW_DELAY); }}
      onMouseLeave={cancelHover}
    >
      <div className="clip-text">{entry.text.slice(0, SHOW_CHARS)}</div>
      <div className="clip-meta">
        {!pinned && <span>{hhmm(entry.copiedMs)}</span>}
        {entry.text.length > SHOW_CHARS && <span>{entry.text.length.toLocaleString()} 字</span>}
      </div>
      <div className="feedback">{feedback === "copied" ? "已複製" : feedback === "error" ? "複製失敗" : ""}</div>
      <div className="clip-actions">
        <button
          className={`clip-btn pin ${pinned ? "on" : ""}`}
          title={pinned ? "取消釘選" : "釘選(會保存,重開程式後仍在)"}
          aria-label={pinned ? "取消釘選" : "釘選"}
          aria-pressed={pinned}
          onClick={togglePin}
        >
          <Star filled={pinned} />
        </button>
        <button className="clip-btn del" title="刪除這筆" aria-label="刪除這筆" onClick={remove}>×</button>
      </div>
    </div>
  );
}

interface ViewProps {
  data: ClipList | null;
  query: string;
  onHover: (e: ClipEntry | null) => void;
  onError: (msg: string) => void;
}

export function ClipsView({ data, query, onHover, onError }: ViewProps) {
  const q = query.trim().toLowerCase();
  const match = (c: ClipEntry) => !q || c.text.toLowerCase().includes(q);

  const pins = useMemo(() => (data?.pins ?? []).filter(match), [data, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = useMemo(
    () => groupByDay((data?.items ?? []).filter(match).map((c) => ({ ...c, modifiedMs: c.copiedMs }))),
    [data, q], // eslint-disable-line react-hooks/exhaustive-deps
  );

  if (!data) return null;
  const nothing = data.pins.length === 0 && data.items.length === 0;

  let index = 0;
  return (
    <>
      {pins.length > 0 && (
        <section>
          <h2>釘選</h2>
          <div className="clip-list">
            {pins.map((c) => <ClipItem key={c.id} entry={c} index={index++} pinned onHover={onHover} onError={onError} />)}
          </div>
        </section>
      )}

      {!data.enabled && <p className="hint">剪貼簿記錄已關閉,不會記錄新的文字;釘選的項目仍可使用。<br />可在系統匣 → 設定 開啟。</p>}
      {data.enabled && nothing && (
        <p className="hint">
          還沒有複製過文字。<br />
          複製的文字會出現在這裡,只保存在記憶體中,結束程式就會清空。<br />
          按 ☆ 釘選常用的內容,釘選的會保存下來。
        </p>
      )}
      {!nothing && q && pins.length === 0 && groups.length === 0 && <p className="hint">沒有符合「{query}」的內容</p>}

      {groups.map((g) => (
        <section key={g.key}>
          <h2>{g.label}</h2>
          <div className="clip-list">
            {g.items.map((c) => <ClipItem key={c.id} entry={c} index={index++} pinned={false} onHover={onHover} onError={onError} />)}
          </div>
        </section>
      ))}
    </>
  );
}
