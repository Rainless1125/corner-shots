import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ContextMenu, type MenuItem } from "./ContextMenu";
import { useDragSort } from "./lib/useDragSort";

export interface NoteItem {
  id: number;
  title: string;
  text: string;
  updatedMs: number;
}

/** 打字後多久自動儲存 */
const SAVE_DELAY = 400;

const timeLabel = (ms: number) => {
  const d = new Date(ms);
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return d.toDateString() === new Date().toDateString() ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
};

/** 標題以外的內容,作為列表的預覽 */
const previewOf = (text: string) => {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  return lines.slice(1).join(" ");
};

interface Props {
  data: NoteItem[] | null;
  query: string;
  onToast: (msg: string, kind?: "info" | "error") => void;
  /** 編輯區需要鍵盤:暫時讓視窗可取得焦點並暫停自動收起(與搜尋框相同) */
  onInputFocus: (on: boolean) => void;
  /** 通知外層是否正在編輯單張便條(編輯中隱藏上方搜尋列) */
  onEditingChange?: (editing: boolean) => void;
}

export function NotesView({ data, query, onToast, onInputFocus, onEditingChange }: Props) {
  const [editing, setEditing] = useState<number | null>(null);
  const [text, setText] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [menu, setMenu] = useState<{ n: NoteItem; x: number; y: number } | null>(null);
  const timer = useRef<number>();
  // 卸載或收起時仍要拿到最新內容來儲存
  const latest = useRef({ editing: null as number | null, text: "", dirty: false });
  latest.current.editing = editing;
  latest.current.text = text;

  const save = (id: number, value: string) =>
    invoke("update_note", { id, text: value }).catch((e) => onToast(String(e)));

  /** 立即儲存尚未存的內容,並刪除沒寫任何東西的便條 */
  const flush = () => {
    clearTimeout(timer.current);
    const { editing: id, text: value, dirty } = latest.current;
    if (id === null) return;
    const done = dirty ? save(id, value) : Promise.resolve();
    latest.current.dirty = false;
    done.then(() => invoke("discard_note_if_blank", { id }).catch(() => {}));
  };

  const close = () => {
    flush();
    setEditing(null);
    setConfirmDelete(false);
  };

  // 視窗收起(清單被清空)時存檔並回到列表
  useEffect(() => {
    if (!data) { close(); setMenu(null); }
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  // 切換到其他分頁(元件卸載)時存檔
  useEffect(() => () => flush(), []); // eslint-disable-line react-hooks/exhaustive-deps

  // 離開編輯畫面時主動結束輸入狀態:編輯區被移除時瀏覽器不會觸發 blur
  useEffect(() => {
    if (editing === null) onInputFocus(false);
    onEditingChange?.(editing !== null);
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { onInputFocus(false); onEditingChange?.(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const q = query.trim().toLowerCase();
  const filtered = useMemo(() => (data ?? []).filter((n) => !q || n.text.toLowerCase().includes(q)), [data, q]);
  const sort = useDragSort(filtered, !q && editing === null, (ids) => {
    invoke("reorder_notes", { ids }).catch((e) => onToast(String(e)));
  });

  if (!data) return null;

  const open = (n: NoteItem) => {
    setEditing(n.id);
    setText(n.text);
    setConfirmDelete(false);
    latest.current.dirty = false;
  };

  const create = async () => {
    try {
      const id = await invoke<number>("create_note");
      setEditing(id);
      setText("");
      setConfirmDelete(false);
      latest.current.dirty = false;
    } catch (e) {
      onToast(String(e));
    }
  };

  const remove = (id: number) => {
    clearTimeout(timer.current);
    latest.current.dirty = false;
    if (editing === id) setEditing(null);
    invoke("delete_note", { id }).then(() => onToast("已刪除便條", "info")).catch((e) => onToast(String(e)));
  };

  // ---------- 編輯畫面 ----------
  if (editing !== null) {
    const note = data.find((n) => n.id === editing);
    const copyCurrent = async () => {
      if (!text.trim()) return;
      clearTimeout(timer.current);
      try {
        // 剛打完字可能還沒過 400ms 防抖,先存檔再複製以確保複製到最新全文
        if (latest.current.dirty) {
          latest.current.dirty = false;
          await invoke("update_note", { id: editing, text });
        }
        await invoke("copy_note", { id: editing });
        onToast("已複製全文", "info");
      } catch (e) {
        onToast(String(e));
      }
    };
    return (
      <div className="note-editor">
        <div className="note-bar">
          <button className="note-back" onClick={close}>← 全部便條</button>
          <span className="note-time">{note ? `${timeLabel(note.updatedMs)} 儲存` : ""}</span>
          <button
            className="note-copy"
            disabled={!text.trim()}
            onMouseDown={(e) => e.preventDefault()}
            onClick={copyCurrent}
            title="複製全文"
          >
            複製全文
          </button>
          <button
            className={`note-del ${confirmDelete ? "armed" : ""}`}
            onClick={() => (confirmDelete ? remove(editing) : setConfirmDelete(true))}
            onBlur={() => setConfirmDelete(false)}
          >
            {confirmDelete ? "確定刪除?" : "刪除"}
          </button>
        </div>
        <textarea
          className="note-text"
          value={text}
          autoFocus
          spellCheck={false}
          placeholder="寫點什麼…第一行會成為標題,內容會自動儲存"
          onFocus={() => onInputFocus(true)}
          onBlur={() => { onInputFocus(false); flushPending(); }}
          onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}
          onChange={(e) => {
            const value = e.target.value;
            setText(value);
            latest.current.dirty = true;
            clearTimeout(timer.current);
            timer.current = window.setTimeout(() => { latest.current.dirty = false; save(editing, value); }, SAVE_DELAY);
          }}
        />
      </div>
    );
  }

  // 編輯區失去焦點時立刻存檔(不刪除空白便條,使用者可能只是點了別處)
  function flushPending() {
    clearTimeout(timer.current);
    const { editing: id, text: value, dirty } = latest.current;
    if (id !== null && dirty) {
      latest.current.dirty = false;
      save(id, value);
    }
  }

  // ---------- 列表 ----------
  const menuItems = (n: NoteItem): MenuItem[] => [
    { label: "開啟", onSelect: () => open(n) },
    { label: "複製內容", onSelect: () => invoke("copy_note", { id: n.id }).then(() => onToast("已複製", "info")).catch((e) => onToast(String(e))) },
    { label: "刪除", confirm: "再按一次確認刪除", separatorBefore: true, onSelect: () => remove(n.id) },
  ];

  return (
    <div className="notes">
      <button className="sc-add" onClick={create}><span aria-hidden="true">＋</span> 新增便條</button>
      {data.length === 0 && (
        <p className="hint">還沒有便條。<br />按「新增便條」開始記錄,第一行會成為標題,內容會自動儲存。</p>
      )}
      {q && data.length > 0 && filtered.length === 0 && <p className="hint">沒有符合「{query}」的便條</p>}
      <div className="note-list" ref={sort.listRef}>
        {sort.sorted.map((n, i) => (
          <div
            key={n.id}
            {...sort.rowProps(n.id)}
            className={`note-card ${sort.draggingId === n.id ? "is-dragging" : ""}`}
            style={{ animationDelay: `${Math.min(i, 11) * 18}ms`, ...sort.rowProps(n.id).style }}
            onClick={() => { if (!sort.wasDragged()) open(n); }}
            onContextMenu={(e) => { e.preventDefault(); setMenu({ n, x: e.clientX, y: e.clientY }); }}
          >
            <div className={`note-title ${n.title ? "" : "is-empty"}`}>{n.title || "空白便條"}</div>
            {previewOf(n.text) && <div className="note-preview">{previewOf(n.text)}</div>}
            <div className="note-meta">{timeLabel(n.updatedMs)}</div>
          </div>
        ))}
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.n)} onClose={() => setMenu(null)} />}
    </div>
  );
}
