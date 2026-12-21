import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { ContextMenu, type MenuItem } from "./ContextMenu";
import { groupByDay } from "./lib/group";
import { CUSTOM_PIN_VARS, expandPinVars, hasPinVars, TIME_PIN_VARS, unsetCustomVars, type PinVarsValues } from "./lib/pinVars";
import { useDragSort } from "./lib/useDragSort";

export interface ClipEntry {
  id: number;
  kind?: "text" | "image";
  text: string;
  width?: number;
  height?: number;
  copiedMs: number;
}
export interface ClipList { enabled: boolean; pins: ClipEntry[]; items: ClipEntry[]; pinVars?: PinVarsValues }

export const isImageClip = (c: ClipEntry) => c.kind === "image";
export const clipThumbSrc = (id: number) => convertFileSrc(`clip-${id}`, "thumb");
export const clipPreviewSrc = (id: number) => convertFileSrc(`clip-${id}.l`, "thumb");

export function matchesClipQuery(c: ClipEntry, q: string): boolean {
  if (!q) return true;
  if (isImageClip(c)) {
    const dims = c.width && c.height ? `${c.width}×${c.height} ${c.width}x${c.height}` : "";
    return `圖片 image img ${dims}`.toLowerCase().includes(q);
  }
  return c.text.toLowerCase().includes(q);
}

/** 清單中每筆最多顯示的字數(完整內容在 hover 預覽) */
const SHOW_CHARS = 280;
const PREVIEW_DELAY = 500;

const hhmm = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

function defaultClipImageName(copiedMs: number): string {
  const d = new Date(copiedMs || Date.now());
  const p2 = (n: number) => String(n).padStart(2, "0");
  return `clip_${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}.png`;
}

/** 內容是否長到清單裡顯示不完,才需要 hover 預覽 */
export const isLong = (text: string) => text.length > SHOW_CHARS || text.split("\n").length > 3;

interface ItemProps {
  entry: ClipEntry;
  index: number;
  pinned: boolean;
  /** 複製後是否自動收起視窗(「滑鼠移開即關」模式) */
  autoClose: boolean;
  onAutoHide: (ms: number) => void;
  onHover: (e: ClipEntry | null) => void;
  onToast: (msg: string, kind?: "info" | "error") => void;
  onEdit?: (e: ClipEntry) => void;
  onPinScreen?: (e: ClipEntry) => void;
  onAnnotate?: (e: ClipEntry) => void;
  onSaveToShots?: (e: ClipEntry) => void;
  onSaveAs?: (e: ClipEntry) => void;
  onMenu?: (e: ClipEntry, x: number, y: number) => void;
  /** 釘選分頁的拖曳排序(其他情況為 undefined) */
  sort?: {
    props: { "data-sort-id": number; onMouseDown: (e: React.MouseEvent) => void; style?: React.CSSProperties };
    dragging: boolean;
    wasDragged: () => boolean;
  };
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

/** 圖釘圖示:將圖片釘選到螢幕最上層 */
function PinScreenIcon() {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
      <path
        d="M9.8 2.2l4 4-1.2 1.2-.9-.3-2.5 2.5.4 1.8-1.1 1.1-2.5-2.5-3.2 3.2-.7-.7 3.2-3.2-2.5-2.5 1.1-1.1 1.8.4 2.5-2.5-.3-.9z"
        fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round"
      />
    </svg>
  );
}

/** 鉛筆圖示:編輯釘選內容 */
function Pencil() {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
      <path
        d="M11.3 2.4a1.4 1.4 0 0 1 2 2l-7.5 7.5-2.6.6.6-2.6z"
        fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round"
      />
    </svg>
  );
}

/** 資料夾加箭頭:快速保存到截圖資料夾 */
function SaveToShotsIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path
        d="M2 4.5A1.5 1.5 0 0 1 3.5 3h3l1.3 1.5h4.7A1.5 1.5 0 0 1 14 6v5.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 11.5z"
        fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round"
      />
      <path d="M8 6.8v3.8M6.4 9.1L8 10.7l1.6-1.6" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 下載箭頭:另存圖片到自選路徑 */
function SaveAsIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M8 2.2v7.3M5.3 6.9L8 9.6l2.7-2.7" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3 11.2v1.6a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-1.6" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

type Feedback = "idle" | "copied" | "error";

function ClipItem({
  entry, index, pinned, autoClose, onAutoHide, onHover, onToast, onEdit, onPinScreen, onAnnotate, onSaveToShots, onSaveAs, onMenu, sort,
}: ItemProps) {
  const [feedback, setFeedback] = useState<Feedback>("idle");
  const timer = useRef<number>();
  const feedbackTimer = useRef<number>();
  useEffect(() => () => { clearTimeout(timer.current); clearTimeout(feedbackTimer.current); }, []);

  const cancelHover = () => { clearTimeout(timer.current); onHover(null); };
  const image = isImageClip(entry);
  const dynamic = pinned && !image && hasPinVars(entry.text);

  // 點擊:放回剪貼簿,顯示回饋後收起視窗(與點選截圖的行為一致),由使用者自行 Ctrl+V 貼上
  const copy = async () => {
    if (sort?.wasDragged()) return; // 拖曳排序結束的放開,不算點擊
    cancelHover();
    try {
      await invoke("copy_clip", { id: entry.id });
      setFeedback("copied");
      // 「按 × 關閉」模式不自動收起,方便連續複製
      if (autoClose) onAutoHide(700);
    } catch (err) {
      setFeedback("error");
      if (err) onToast(String(err));
    }
    clearTimeout(feedbackTimer.current);
    feedbackTimer.current = window.setTimeout(() => setFeedback("idle"), 1200);
  };

  const remove = (e: React.MouseEvent) => {
    e.stopPropagation();
    cancelHover();
    invoke("remove_clip", { id: entry.id }).catch((err) => onToast(String(err)));
  };

  // 釘選 / 取消釘選:釘選的項目移到「釘選」分頁並存到 data\pins.json;取消後移回剪貼分頁
  const togglePin = async (e: React.MouseEvent) => {
    e.stopPropagation();
    cancelHover();
    try {
      await invoke(pinned ? "unpin_clip" : "pin_clip", { id: entry.id });
      onToast(pinned ? "已取消釘選,移回「剪貼」分頁" : "已釘選,移到「釘選」分頁", "info");
    } catch (err) {
      onToast(String(err));
    }
  };

  const edit = (e: React.MouseEvent) => {
    e.stopPropagation();
    cancelHover();
    onEdit?.(entry);
  };

  const pinScreen = (e: React.MouseEvent) => {
    e.stopPropagation();
    cancelHover();
    onPinScreen?.(entry);
  };

  const annotate = (e: React.MouseEvent) => {
    e.stopPropagation();
    cancelHover();
    onAnnotate?.(entry);
  };

  const quickSave = (e: React.MouseEvent) => {
    e.stopPropagation();
    cancelHover();
    onSaveToShots?.(entry);
  };

  const saveAs = (e: React.MouseEvent) => {
    e.stopPropagation();
    cancelHover();
    onSaveAs?.(entry);
  };

  return (
    <div
      data-sort-id={sort?.props["data-sort-id"]}
      className={`clip ${pinned ? "is-pinned" : ""} ${image ? "is-image" : ""} ${sort?.dragging ? "is-dragging" : ""} ${feedback !== "idle" ? "has-feedback" : ""} ${feedback === "error" ? "is-error" : ""}`}
      style={{ animationDelay: `${Math.min(index, 11) * 18}ms`, ...sort?.props.style }}
      onMouseDown={(e) => { if (sort) { cancelHover(); sort.props.onMouseDown(e); } }}
      title={image ? "點擊複製圖片 · 右鍵可釘選螢幕、標註美化或另存" : dynamic ? "點擊複製(自動替換動態／自訂變數)" : "點擊複製"}
      onClick={copy}
      onContextMenu={(e) => {
        if (image && onMenu) {
          e.preventDefault();
          cancelHover();
          onMenu(entry, e.clientX, e.clientY);
        }
      }}
      onMouseEnter={() => { if (image || isLong(entry.text) || dynamic) timer.current = window.setTimeout(() => onHover(entry), PREVIEW_DELAY); }}
      onMouseLeave={cancelHover}
    >
      {image ? (
        <div className="clip-img-wrap">
          <img
            src={clipThumbSrc(entry.id)}
            alt={entry.width && entry.height ? `剪貼簿圖片 ${entry.width}×${entry.height}` : "剪貼簿圖片"}
            loading="lazy"
            decoding="async"
            draggable={false}
          />
        </div>
      ) : (
        <div className="clip-text">{entry.text.slice(0, SHOW_CHARS)}</div>
      )}
      <div className="clip-meta">
        {!pinned && <span>{hhmm(entry.copiedMs)}</span>}
        {image && <span>{entry.width && entry.height ? `圖片 · ${entry.width} × ${entry.height}` : "圖片"}</span>}
        {!image && dynamic && <span className="clip-badge">動態</span>}
        {!image && entry.text.length > SHOW_CHARS && <span>{entry.text.length.toLocaleString()} 字</span>}
      </div>
      <div className="feedback">{feedback === "copied" ? (image ? "已複製圖片" : "已複製") : feedback === "error" ? "複製失敗" : ""}</div>
      <div className="clip-actions">
        {image && onPinScreen && (
          <button className="clip-btn pin-screen" title="釘選到螢幕最上層" aria-label="釘選到螢幕最上層" onClick={pinScreen}>
            <PinScreenIcon />
          </button>
        )}
        {image && onAnnotate && (
          <button className="clip-btn annotate" title="標註與美化…" aria-label="標註與美化" onClick={annotate}>
            <Pencil />
          </button>
        )}
        {image && onSaveToShots && (
          <button className="clip-btn save-shot" title="快速保存到截圖資料夾" aria-label="存到截圖資料夾" onClick={quickSave}>
            <SaveToShotsIcon />
          </button>
        )}
        {image && onSaveAs && (
          <button className="clip-btn save-as" title="另存圖片到自選路徑…" aria-label="另存圖片" onClick={saveAs}>
            <SaveAsIcon />
          </button>
        )}
        {pinned && onEdit && (
          <button className="clip-btn edit" title="編輯" aria-label="編輯" onClick={edit}>
            <Pencil />
          </button>
        )}
        {!image && (
          <button
            className={`clip-btn pin ${pinned ? "on" : ""}`}
            title={pinned ? "取消釘選(移回「剪貼」分頁)" : "釘選到「釘選」分頁(會保存,重開程式後仍在)"}
            aria-label={pinned ? "取消釘選" : "釘選"}
            aria-pressed={pinned}
            onClick={togglePin}
          >
            <Star filled={pinned} />
          </button>
        )}
        <button className="clip-btn del" title="刪除這筆" aria-label="刪除這筆" onClick={remove}>×</button>
      </div>
    </div>
  );
}

type PinForm = { mode: "add" } | { mode: "edit"; id: number };

interface ViewProps {
  /** history:剪貼分頁(一般歷史,依日期分組);pins:釘選分頁(依釘選先後) */
  mode: "history" | "pins";
  data: ClipList | null;
  query: string;
  autoClose: boolean;
  onAutoHide: (ms: number) => void;
  onHover: (e: ClipEntry | null) => void;
  onToast: (msg: string, kind?: "info" | "error") => void;
  /** 釘選新增/編輯表單需要鍵盤:暫時讓視窗可取得焦點並暫停自動收起 */
  onInputFocus: (on: boolean) => void;
}

export function ClipsView({ mode, data, query, autoClose, onAutoHide, onHover, onToast, onInputFocus }: ViewProps) {
  const [form, setForm] = useState<PinForm | null>(null);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ entry: ClipEntry; x: number; y: number } | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const pendingCaret = useRef<number | null>(null);
  const savingRef = useRef(false);

  // 視窗收起或切換分頁時關閉表單與右鍵選單
  useEffect(() => {
    if (!data || mode !== "pins") { pendingCaret.current = null; setForm(null); setError(null); }
    if (!data || mode !== "history") setMenu(null);
  }, [data, mode]);

  // 表單開啟後立即同步捲動與聚焦,避免使用者剛打開就點變數按鈕時還未取得焦點
  useLayoutEffect(() => {
    if (!form) return;
    formRef.current?.scrollIntoView({ block: "nearest" });
    inputRef.current?.focus();
  }, [form]);

  // 插入變數後於 DOM 更新當下同步設定游標位置,避免 setTimeout 在快速打字後把游標拉回舊位置
  useLayoutEffect(() => {
    if (pendingCaret.current === null || !inputRef.current) return;
    const pos = pendingCaret.current;
    pendingCaret.current = null;
    inputRef.current.focus();
    inputRef.current.setSelectionRange(pos, pos);
  }, [draft]);

  // 表單關閉或元件卸載時結束輸入狀態,避免視窗卡住不自動收起
  const formOpen = form !== null;
  useEffect(() => {
    if (!formOpen) onInputFocus(false);
  }, [formOpen]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onInputFocus(false), []); // eslint-disable-line react-hooks/exhaustive-deps

  const q = query.trim().toLowerCase();
  const source = mode === "pins" ? data?.pins : data?.items;
  const filtered = useMemo(() => (source ?? []).filter((c) => matchesClipQuery(c, q)), [source, q]);
  const groups = useMemo(
    () => (mode === "history" ? groupByDay(filtered.map((c) => ({ ...c, modifiedMs: c.copiedMs }))) : []),
    [mode, filtered],
  );

  // 釘選分頁可拖曳排序;搜尋中或正在新增/編輯時停用
  const sort = useDragSort(mode === "pins" ? filtered : [], mode === "pins" && !q && !form, (ids) => {
    invoke("reorder_pins", { ids }).catch((e) => onToast(String(e)));
  });

  if (!data) return null;

  const openForm = (f: PinForm, initial = "") => {
    pendingCaret.current = null;
    setForm(f);
    setDraft(initial);
    setError(null);
  };
  const closeForm = () => { pendingCaret.current = null; setForm(null); setError(null); };

  const insertVar = (token: string) => {
    const el = inputRef.current;
    const focused = el !== null && document.activeElement === el;
    const start = focused ? (el.selectionStart ?? draft.length) : draft.length;
    const end = focused ? (el.selectionEnd ?? draft.length) : draft.length;
    const next = draft.slice(0, start) + token + draft.slice(end);
    const pos = start + token.length;
    setError(null);
    if (next === draft) {
      el?.focus();
      el?.setSelectionRange(pos, pos);
      return;
    }
    pendingCaret.current = pos;
    setDraft(next);
  };

  const submit = async () => {
    try {
      if (form?.mode === "edit") await invoke("update_pin", { id: form.id, text: draft });
      else await invoke("add_pin", { text: draft });
      closeForm();
    } catch (e) {
      setError(String(e));
    }
  };

  const saveToShots = async (entry: ClipEntry) => {
    try {
      const name = await invoke<string>("save_clip_image_to_screenshots", { id: entry.id });
      onToast(`已存到截圖資料夾：${name}`, "info");
    } catch (e) {
      onToast(String(e));
    }
  };

  // 開啟系統另存對話框期間維持視窗可聚焦與暫停自動收起,避免「移開即關」在選完路徑前就把視窗收掉
  const saveAs = async (entry: ClipEntry) => {
    if (savingRef.current) return;
    savingRef.current = true;
    await Promise.all([
      invoke("set_popup_focusable", { focusable: true }),
      invoke("set_popup_hold", { hold: true }),
    ]);
    try {
      const dest = await saveDialog({
        title: "另存圖片",
        defaultPath: defaultClipImageName(entry.copiedMs),
        filters: [
          { name: "PNG 圖片", extensions: ["png"] },
          { name: "JPEG 圖片", extensions: ["jpg", "jpeg"] },
        ],
      });
      if (!dest) return;
      const name = await invoke<string>("save_clip_image_as", { id: entry.id, path: dest });
      onToast(`已另存圖片：${name}`, "info");
    } catch (e) {
      onToast(String(e));
    } finally {
      savingRef.current = false;
      await Promise.all([
        invoke("set_popup_focusable", { focusable: false }),
        invoke("set_popup_hold", { hold: false }),
      ]);
    }
  };

  const openEditor = (entry: ClipEntry) => {
    invoke("open_image_editor", { source: "clip", id: String(entry.id) }).catch((e) => onToast(String(e)));
  };

  const pinScreen = (entry: ClipEntry) => {
    invoke("pin_image", { source: "clip", id: String(entry.id) }).catch((e) => onToast(String(e)));
  };

  const imageMenuItems = (entry: ClipEntry): MenuItem[] => [
    {
      label: "複製圖片",
      onSelect: () => {
        invoke("copy_clip", { id: entry.id })
          .then(() => {
            onToast("已複製圖片", "info");
            if (autoClose) onAutoHide(700);
          })
          .catch((e) => onToast(String(e)));
      },
    },
    { label: "標註與美化…", separatorBefore: true, onSelect: () => openEditor(entry) },
    { label: "釘選到螢幕最上層", onSelect: () => pinScreen(entry) },
    { label: "快速存到截圖資料夾", separatorBefore: true, onSelect: () => { void saveToShots(entry); } },
    { label: "另存圖片…", onSelect: () => { void saveAs(entry); } },
    {
      label: "刪除這筆",
      separatorBefore: true,
      onSelect: () => { invoke("remove_clip", { id: entry.id }).catch((e) => onToast(String(e))); },
    },
  ];

  const item = (c: ClipEntry, i: number) => (
    <ClipItem
      key={c.id} entry={c} index={i} pinned={mode === "pins"} autoClose={autoClose} onAutoHide={onAutoHide} onHover={onHover} onToast={onToast}
      onEdit={mode === "pins" ? (e) => openForm({ mode: "edit", id: e.id }, e.text) : undefined}
      onPinScreen={mode === "history" ? pinScreen : undefined}
      onAnnotate={mode === "history" ? openEditor : undefined}
      onSaveToShots={mode === "history" ? saveToShots : undefined}
      onSaveAs={mode === "history" ? saveAs : undefined}
      onMenu={mode === "history" ? (entry, x, y) => setMenu({ entry, x, y }) : undefined}
      sort={mode === "pins" ? { props: sort.rowProps(c.id), dragging: sort.draggingId === c.id, wasDragged: sort.wasDragged } : undefined}
    />
  );
  const noMatch = <p className="hint">沒有符合「{query}」的內容</p>;

  if (mode === "pins") {
    const vars = data.pinVars;
    const draftDynamic = hasPinVars(draft);
    const missingVars = draftDynamic ? unsetCustomVars(draft, vars) : [];
    return (
      <div className="pins">
        {form ? (
          <div className="sc-form" ref={formRef}>
            <textarea
              ref={inputRef}
              className="sc-input pin-input"
              rows={3}
              placeholder="輸入常用文字(支援 {{date}} 時間與 {{MyName}} 等自訂變數…)"
              value={draft}
              spellCheck={false}
              onChange={(e) => { setDraft(e.target.value); setError(null); }}
              onFocus={() => onInputFocus(true)}
              onBlur={() => onInputFocus(false)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); }
                if (e.key === "Escape") { e.stopPropagation(); closeForm(); }
              }}
            />
            <div className="pin-vars" aria-label="插入時間變數">
              {TIME_PIN_VARS.map((v) => (
                <button
                  key={v.token}
                  type="button"
                  className="pin-var-chip"
                  title={`插入 ${v.desc}：${expandPinVars(v.token, vars)}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => insertVar(v.token)}
                >
                  {v.token}
                </button>
              ))}
            </div>
            <div className="pin-vars" aria-label="插入自訂變數">
              {CUSTOM_PIN_VARS.map((v) => {
                const val = vars?.[v.field]?.trim() ?? "";
                return (
                  <button
                    key={v.token}
                    type="button"
                    className={`pin-var-chip ${val ? "is-set" : ""}`}
                    title={val ? `插入 ${v.label}：${val.slice(0, 60)}` : `插入 ${v.label}(尚未在設定填寫)`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => insertVar(v.token)}
                  >
                    {v.token}
                  </button>
                );
              })}
            </div>
            {draftDynamic && (
              <div className="pin-preview-box">
                <div className="pin-preview" title="點擊複製時會依當下時間與設定值自動替換">
                  <b>預覽</b>
                  <span>{expandPinVars(draft, vars).slice(0, 160) || "(空白)"}</span>
                </div>
                {missingVars.length > 0 && (
                  <div className="pin-preview-warn">
                    <span>{missingVars.join("、")} 尚未填寫</span>
                    <button
                      type="button"
                      className="pin-open-settings"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => invoke("open_settings", { tab: "vars" }).catch((e) => onToast(String(e)))}
                    >
                      前往設定
                    </button>
                  </div>
                )}
              </div>
            )}
            {error && <p className="sc-error">{error}</p>}
            <div className="sc-form-actions">
              <span className="pin-hint">Ctrl+Enter {form.mode === "edit" ? "儲存" : "新增"}</span>
              <button className="sc-btn" onMouseDown={(e) => e.preventDefault()} onClick={closeForm}>取消</button>
              <button className="sc-btn primary" onMouseDown={(e) => e.preventDefault()} onClick={submit} disabled={!draft.trim()}>{form.mode === "edit" ? "儲存" : "新增"}</button>
            </div>
          </div>
        ) : (
          <button className="sc-add" onClick={() => openForm({ mode: "add" })}>
            <span aria-hidden="true">＋</span> 新增釘選
          </button>
        )}

        {data.pins.length === 0 && !form && (
          <p className="hint">
            還沒有釘選的文字。<br />
            按「新增釘選」手動建立(支援 <code>{"{{date}}"}</code> 時間與 <code>{"{{MyName}}"}</code> 等設定自訂變數),或在「剪貼」分頁按 ☆ 釘選到這裡。<br />
            釘選的內容會保存下來,重開程式後仍在。
          </p>
        )}
        {data.pins.length > 0 && filtered.length === 0 && noMatch}
        {filtered.length > 0 && <div className="clip-list" ref={sort.listRef}>{sort.sorted.map(item)}</div>}
      </div>
    );
  }

  if (!data.enabled) return <p className="hint">剪貼簿記錄已關閉,不會記錄新的文字與圖片。<br />可在系統匣 → 設定 開啟;「釘選」分頁的內容不受影響。</p>;
  if (data.items.length === 0)
    return (
      <p className="hint">
        還沒有複製過文字或圖片。<br />
        複製的文字與圖片會出現在這裡,只保存在記憶體中,結束程式就會清空。<br />
        常用的文字可按 ☆ 釘選到「釘選」分頁保存下來。
      </p>
    );
  if (groups.length === 0) return noMatch;

  let index = 0;
  return (
    <>
      {groups.map((g) => (
        <section key={g.key}>
          <h2>{g.label}</h2>
          <div className="clip-list">{g.items.map((c) => item(c, index++))}</div>
        </section>
      ))}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={imageMenuItems(menu.entry)} onClose={() => setMenu(null)} />}
    </>
  );
}
