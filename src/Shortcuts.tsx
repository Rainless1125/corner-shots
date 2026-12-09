import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open as pickDialog } from "@tauri-apps/plugin-dialog";
import { ContextMenu, type MenuItem } from "./ContextMenu";
import { useDragSort } from "./lib/useDragSort";

export interface ShortcutItem {
  id: number;
  name: string;
  target: string;
  kind: "url" | "folder" | "file" | "missing";
}

type Form = { mode: "add" } | { mode: "edit"; id: number };

function KindIcon({ kind }: { kind: ShortcutItem["kind"] }) {
  const p = { fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <svg className={`sc-icon ${kind}`} viewBox="0 0 24 24" aria-hidden="true">
      {kind === "url" && (<><circle cx="12" cy="12" r="8.5" {...p} /><path d="M3.5 12h17M12 3.5c2.6 2.4 3.9 5.2 3.9 8.5s-1.3 6.1-3.9 8.5c-2.6-2.4-3.9-5.2-3.9-8.5S9.4 5.9 12 3.5z" {...p} /></>)}
      {kind === "folder" && <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.6l2 2h8.4A1.5 1.5 0 0 1 21 8.5v9A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z" fill="currentColor" />}
      {kind === "file" && (<><path d="M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" {...p} /><path d="M14 3v5h5" {...p} /></>)}
      {kind === "missing" && (<><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.6l2 2h8.4A1.5 1.5 0 0 1 21 8.5v9A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z" {...p} /><path d="M10 11l4 4M14 11l-4 4" {...p} /></>)}
    </svg>
  );
}

interface Props {
  data: ShortcutItem[] | null;
  query: string;
  /** 拖曳檔案/資料夾經過視窗上方 */
  dropActive: boolean;
  onToast: (msg: string, kind?: "info" | "error") => void;
  /** 輸入框需要鍵盤:暫時讓視窗可取得焦點並暫停自動收起(與搜尋框相同) */
  onInputFocus: (on: boolean) => void;
}

export function ShortcutsView({ data, query, dropActive, onToast, onInputFocus }: Props) {
  const [form, setForm] = useState<Form | null>(null);
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ s: ShortcutItem; x: number; y: number } | null>(null);
  const targetRef = useRef<HTMLInputElement>(null);
  const browsingRef = useRef(false);

  // 視窗收起(清單被清空)時關閉表單與選單
  useEffect(() => {
    if (!data) { setForm(null); setMenu(null); browsingRef.current = false; }
  }, [data]);

  // 表單關閉時主動結束「輸入狀態」:正在輸入的欄位被移除時瀏覽器不會觸發 blur,
  // 不處理的話視窗會一直維持可取得焦點、暫停自動收起
  const formOpen = form !== null;
  useEffect(() => {
    if (!formOpen) { browsingRef.current = false; onInputFocus(false); }
  }, [formOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  const q = query.trim().toLowerCase();
  const filtered = useMemo(
    () => (data ?? []).filter((s) => !q || s.name.toLowerCase().includes(q) || s.target.toLowerCase().includes(q)),
    [data, q],
  );

  // 拖曳排序:搜尋中(只顯示部分項目)或正在編輯時停用
  const sort = useDragSort(filtered, !q && !form, (ids) => {
    invoke("reorder_shortcuts", { ids }).catch((e) => onToast(String(e)));
  });

  if (!data) return null;

  const openForm = (f: Form, s?: ShortcutItem) => {
    setForm(f);
    setName(s?.name ?? "");
    setTarget(s?.target ?? "");
    setError(null);
    window.setTimeout(() => targetRef.current?.focus(), 0);
  };
  const closeForm = () => { setForm(null); setError(null); };

  const submit = async () => {
    try {
      if (form?.mode === "edit") await invoke("update_shortcut", { id: form.id, name, target });
      else await invoke("add_shortcut", { name, target });
      closeForm();
    } catch (e) {
      setError(String(e));
    }
  };

  // 開啟系統檔案/資料夾選擇器期間維持可聚焦並暫停自動收起:
  // 原生對話框打開時會搶走 WebView 焦點並觸發輸入框 onBlur,必須以 browsingRef 擋掉該次 onBlur,
  // 否則 hold 會被關掉導致「移開即關」模式下視窗在選完前就收起、表單被清空。
  const browse = async (directory: boolean) => {
    if (browsingRef.current) return;
    browsingRef.current = true;
    await Promise.all([
      invoke("set_popup_focusable", { focusable: true }),
      invoke("set_popup_hold", { hold: true }),
    ]);
    try {
      const picked = await pickDialog({ directory, title: directory ? "選擇資料夾" : "選擇檔案" });
      if (typeof picked === "string") {
        setTarget(picked);
        setError(null);
      }
    } catch (e) {
      setError(String(e));
    } finally {
      browsingRef.current = false;
      if (targetRef.current) {
        onInputFocus(true);
        targetRef.current.focus();
      } else {
        onInputFocus(false);
      }
    }
  };

  const run = (cmd: string, id: number, done?: string) =>
    invoke(cmd, { id }).then(() => done && onToast(done, "info")).catch((e) => onToast(String(e)));

  const menuItems = (s: ShortcutItem): MenuItem[] => {
    const items: MenuItem[] = [{ label: "開啟", onSelect: () => run("open_shortcut", s.id) }];
    if (s.kind !== "url") items.push({ label: "開啟檔案位置", onSelect: () => run("reveal_shortcut", s.id) });
    items.push(
      { label: s.kind === "url" ? "複製網址" : "複製路徑", onSelect: () => run("copy_shortcut_target", s.id, "已複製") },
      { label: "編輯", separatorBefore: true, onSelect: () => openForm({ mode: "edit", id: s.id }, s) },
      { label: "上移", onSelect: () => run("move_shortcut_up", s.id) },
      { label: "下移", onSelect: () => run("move_shortcut_down", s.id) },
      { label: "刪除", confirm: "再按一次確認刪除", separatorBefore: true, onSelect: () => run("remove_shortcut", s.id) },
    );
    return items;
  };

  const inputProps = {
    spellCheck: false,
    onFocus: () => onInputFocus(true),
    onBlur: () => { if (!browsingRef.current) onInputFocus(false); },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Enter") submit();
      if (e.key === "Escape") { e.stopPropagation(); closeForm(); }
    },
  };

  return (
    <div className={`shortcuts ${dropActive ? "is-drop" : ""}`}>
      {form ? (
        <div className="sc-form">
          <input ref={targetRef} className="sc-input" placeholder="資料夾路徑或網址,例如 C:\專案 或 https://…" value={target}
            onChange={(e) => { setTarget(e.target.value); setError(null); }} {...inputProps} />
          <div className="sc-pick-row">
            <button type="button" className="sc-pick" onMouseDown={(e) => e.preventDefault()} onClick={() => browse(true)}>選擇資料夾…</button>
            <button type="button" className="sc-pick" onMouseDown={(e) => e.preventDefault()} onClick={() => browse(false)}>選擇檔案…</button>
          </div>
          <input className="sc-input" placeholder="名稱(可留空,自動帶入)" value={name}
            onChange={(e) => setName(e.target.value)} {...inputProps} />
          {error && <p className="sc-error">{error}</p>}
          <div className="sc-form-actions">
            <button type="button" className="sc-btn" onMouseDown={(e) => e.preventDefault()} onClick={closeForm}>取消</button>
            <button type="button" className="sc-btn primary" onMouseDown={(e) => e.preventDefault()} onClick={submit} disabled={!target.trim()}>{form.mode === "edit" ? "儲存" : "新增"}</button>
          </div>
        </div>
      ) : (
        <button className="sc-add" onClick={() => openForm({ mode: "add" })}>
          <span aria-hidden="true">＋</span> 新增捷徑
        </button>
      )}

      {data.length === 0 && !form && (
        <p className="hint">
          還沒有捷徑。<br />
          按「新增捷徑」輸入資料夾路徑或網址,之後點一下就能開啟。<br />
          也可以把資料夾從檔案總管拖進這個分頁。
        </p>
      )}
      {q && data.length > 0 && filtered.length === 0 && <p className="hint">沒有符合「{query}」的捷徑</p>}

      <div className="sc-list" ref={sort.listRef}>
        {sort.sorted.map((s, i) => (
          <div
            key={s.id}
            {...sort.rowProps(s.id)}
            className={`sc-row ${s.kind === "missing" ? "is-missing" : ""} ${sort.draggingId === s.id ? "is-dragging" : ""}`}
            style={{ animationDelay: `${Math.min(i, 11) * 18}ms`, ...sort.rowProps(s.id).style }}
            title={s.kind === "missing" ? `${s.target}\n(找不到)` : s.target}
            onClick={() => { if (!sort.wasDragged()) run("open_shortcut", s.id); }}
            onContextMenu={(e) => { e.preventDefault(); setMenu({ s, x: e.clientX, y: e.clientY }); }}
          >
            <KindIcon kind={s.kind} />
            <span className="sc-text">
              <span className="sc-name">{s.name}</span>
              <span className="sc-target">{s.kind === "missing" ? `找不到:${s.target}` : s.target}</span>
            </span>
          </div>
        ))}
      </div>

      {dropActive && <div className="sc-drop">放開以新增捷徑</div>}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.s)} onClose={() => setMenu(null)} />}
    </div>
  );
}
