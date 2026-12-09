import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { groupByDay } from "./lib/group";
import { ContextMenu, type MenuItem } from "./ContextMenu";

export interface FileItem {
  id: number;
  path: string;
  name: string;
  dir: string;
  isDir: boolean;
  exists: boolean;
  copiedMs: number;
}

/** 滑鼠按下後移動超過此距離就視為拖曳 */
const DRAG_THRESHOLD = 6;

const ext = (name: string) => {
  const i = name.lastIndexOf(".");
  return i > 0 && i < name.length - 1 ? name.slice(i + 1).toUpperCase().slice(0, 4) : "";
};

function FileIcon({ item }: { item: FileItem }) {
  if (item.isDir)
    return (
      <svg className="file-icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.6l2 2h8.4A1.5 1.5 0 0 1 21 8.5v9A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z" fill="currentColor" />
      </svg>
    );
  return (
    <span className="file-icon doc" aria-hidden="true">
      <svg viewBox="0 0 24 24">
        <path d="M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M14 3v5h5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      </svg>
      <b>{ext(item.name)}</b>
    </span>
  );
}

interface Props {
  data: FileItem[] | null;
  enabled: boolean;
  query: string;
  autoClose: boolean;
  onAutoHide: (ms: number) => void;
  onToast: (msg: string, kind?: "info" | "error") => void;
}

export function FilesView({ data, enabled, query, autoClose, onAutoHide, onToast }: Props) {
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [menu, setMenu] = useState<{ f: FileItem; x: number; y: number } | null>(null);
  const down = useRef<{ x: number; y: number; id: number } | null>(null);
  const dragged = useRef(false);

  // 視窗收起(清單被清空)時清除選取;清單更新時移除已不在清單或已不存在的選取
  useEffect(() => {
    if (!data) {
      setMenu(null);
      return setSel(new Set());
    }
    setSel((s) => new Set([...s].filter((id) => data.some((f) => f.id === id && f.exists))));
  }, [data]);

  const q = query.trim().toLowerCase();
  const filtered = useMemo(
    () => (data ?? []).filter((f) => !q || f.name.toLowerCase().includes(q) || f.dir.toLowerCase().includes(q)),
    [data, q],
  );
  const groups = useMemo(() => groupByDay(filtered.map((f) => ({ ...f, modifiedMs: f.copiedMs }))), [filtered]);
  const selectable = filtered.filter((f) => f.exists);
  const allSelected = selectable.length > 0 && selectable.every((f) => sel.has(f.id));

  if (!data) return null;
  if (!enabled) return <p className="hint">剪貼簿記錄已關閉,不會記錄複製的檔案。<br />可在系統匣 → 設定 開啟。</p>;
  if (data.length === 0)
    return (
      <p className="hint">
        還沒有複製過檔案。<br />
        在檔案總管選取檔案或資料夾後按 Ctrl+C,就會出現在這裡;可以從不同資料夾陸續累積。<br />
        之後勾選要的檔案按「複製」,到目標資料夾按 Ctrl+V 就能一次貼上。
      </p>
    );

  const toggle = (f: FileItem) => {
    if (!f.exists) return;
    setSel((s) => {
      const n = new Set(s);
      if (n.has(f.id)) n.delete(f.id); else n.add(f.id);
      return n;
    });
  };

  const toggleAll = () => setSel(allSelected ? new Set() : new Set(selectable.map((f) => f.id)));

  // 依清單順序取出選取的 id
  const selectedIds = () => (data ?? []).filter((f) => sel.has(f.id) && f.exists).map((f) => f.id);

  const copy = async (ids: number[] = selectedIds()) => {
    if (ids.length === 0) return;
    try {
      const n = await invoke<number>("copy_files", { ids });
      onToast(`已複製 ${n} 個項目,到目標資料夾按 Ctrl+V 貼上`, "info");
      if (autoClose) onAutoHide(900);
    } catch (e) {
      onToast(String(e));
    }
  };

  const remove = (e: React.MouseEvent | null, f: FileItem) => {
    e?.stopPropagation();
    invoke("remove_file_entry", { id: f.id });
  };

  const run = (cmd: string, id: number) => invoke(cmd, { id }).catch((err) => onToast(String(err)));

  // 右鍵選單:已不存在的項目只能從清單移除;不提供刪除檔案(這裡是使用者各處的原始檔案)
  const menuItems = (f: FileItem): MenuItem[] => {
    const remove_: MenuItem = { label: "從清單移除", hint: "不會刪除檔案", separatorBefore: f.exists, onSelect: () => remove(null, f) };
    if (!f.exists) return [remove_];
    const ids = selectedIds();
    const items: MenuItem[] = [];
    if (sel.has(f.id) && ids.length > 1) items.push({ label: `複製已選的 ${ids.length} 個`, onSelect: () => copy(ids) });
    items.push(
      { label: f.isDir ? "複製這個資料夾" : "複製這個檔案", onSelect: () => copy([f.id]) },
      { label: "開啟檔案位置", separatorBefore: true, onSelect: () => run("reveal_file_entry", f.id) },
      { label: f.isDir ? "開啟資料夾" : "用預設程式開啟", onSelect: () => run("open_file_entry", f.id) },
      remove_,
    );
    return items;
  };

  // 拖曳:拖的是已選取的項目就一次拖走全部選取,否則只拖這一個
  const onMouseMove = (e: React.MouseEvent) => {
    const d = down.current;
    if (!d || dragged.current) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > DRAG_THRESHOLD) {
      dragged.current = true;
      const ids = sel.has(d.id) ? selectedIds() : [d.id];
      down.current = null;
      invoke("start_drag_files", { ids }).catch((err) => onToast(String(err)));
    }
  };

  const count = selectedIds().length;
  let index = 0;
  return (
    <div className="files">
      {q && filtered.length === 0 && <p className="hint">沒有符合「{query}」的檔案</p>}
      {groups.map((g) => (
        <section key={g.key}>
          <h2>{g.label}</h2>
          <div className="file-list">
            {g.items.map((f) => (
              <div
                key={f.id}
                className={`file-row ${sel.has(f.id) ? "is-selected" : ""} ${f.exists ? "" : "is-missing"}`}
                style={{ animationDelay: `${Math.min(index++, 11) * 18}ms` }}
                title={f.exists ? f.path : `${f.path}\n(已不存在)`}
                onMouseDown={(e) => { if (e.button === 0 && f.exists) { down.current = { x: e.clientX, y: e.clientY, id: f.id }; dragged.current = false; } }}
                onMouseUp={() => { down.current = null; }}
                onMouseLeave={() => { down.current = null; }}
                onMouseMove={onMouseMove}
                onClick={() => { if (dragged.current) { dragged.current = false; return; } toggle(f); }}
                onContextMenu={(e) => { e.preventDefault(); down.current = null; setMenu({ f, x: e.clientX, y: e.clientY }); }}
              >
                <span className={`check ${sel.has(f.id) ? "on" : ""}`} aria-hidden="true">
                  <svg viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </span>
                <FileIcon item={f} />
                <span className="file-text">
                  <span className="file-name">{f.name}</span>
                  <span className="file-dir">{f.exists ? f.dir : "已不存在"}</span>
                </span>
                <button className="clip-btn del" title="從清單移除(不會刪除檔案)" aria-label="從清單移除" onClick={(e) => remove(e, f)}>×</button>
              </div>
            ))}
          </div>
        </section>
      ))}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.f)} onClose={() => setMenu(null)} />}
      <div className="file-bar">
        <button className="link" onClick={toggleAll} disabled={selectable.length === 0}>{allSelected ? "取消全選" : "全選"}</button>
        <span className="file-bar-count">{count > 0 ? `已選 ${count} 個` : "點選檔案以勾選"}</span>
        <button className="primary" onClick={() => copy()} disabled={count === 0}>複製 {count > 0 ? `${count} 個` : ""}</button>
      </div>
    </div>
  );
}
