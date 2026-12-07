import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { evaluate, MAX_EXPR_LEN } from "./lib/calc";

interface HistoryItem {
  id: number;
  expr: string;
  display: string;
  plain: string;
}

const MAX_HISTORY = 20;

interface PickedColor {
  id: number;
  hex: string;
  r: number;
  g: number;
  b: number;
}

const MAX_COLORS = 12;

interface OcrItem {
  id: number;
  text: string;
}

const MAX_OCRS = 12;

/**
 * 計算機的輸入與歷史、取過的顏色、辨識過的文字都只放在記憶體(不寫檔):切換分頁、收起視窗都還在,關閉程式後清空。
 * 放在模組層級,分頁切走時元件卸載也不會遺失。
 */
const memory = { expr: "", history: [] as HistoryItem[], colors: [] as PickedColor[], ocrs: [] as OcrItem[], nextId: 1 };

type Tool = "calc" | "color" | "ocr";
const TOOLS: { id: Tool; label: string }[] = [
  { id: "calc", label: "計算機" },
  { id: "color", label: "螢幕取色" },
  { id: "ocr", label: "螢幕取字" },
];
const TOOL_KEY = "corner-shots.tool";
const loadTool = (): Tool => {
  try {
    const v = localStorage.getItem(TOOL_KEY);
    return v === "color" || v === "ocr" ? v : "calc";
  } catch { return "calc"; }
};

const rgbText = (c: { r: number; g: number; b: number }) => `rgb(${c.r}, ${c.g}, ${c.b})`;

interface Props {
  onToast: (msg: string, kind?: "info" | "error") => void;
  /** 輸入框需要鍵盤:暫時讓視窗可取得焦點並暫停自動收起(與搜尋框相同) */
  onInputFocus: (on: boolean) => void;
}

/** 「工具」分頁:上方小分頁切換各個工具(計算機、螢幕取色、螢幕取字,之後的小工具也放這裡) */
export function ToolsView(props: Props) {
  const [tool, setTool] = useState<Tool>(loadTool);
  const choose = (t: Tool) => {
    setTool(t);
    try { localStorage.setItem(TOOL_KEY, t); } catch { /* 無法儲存時只影響下次預設 */ }
  };
  return (
    <div className="tools">
      <div className="tool-tabs" role="tablist" aria-label="工具">
        {TOOLS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tool === t.id} className={tool === t.id ? "on" : ""} onClick={() => choose(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {tool === "calc" ? <Calculator {...props} /> : tool === "color" ? <ColorPicker onToast={props.onToast} /> : <ScreenOcr onToast={props.onToast} />}
    </div>
  );
}

function Calculator({ onToast, onInputFocus }: Props) {
  const [expr, setExpr] = useState(memory.expr);
  const [history, setHistory] = useState(memory.history);
  const input = useRef<HTMLInputElement>(null);
  const focused = useRef(false);
  const result = useMemo(() => evaluate(expr), [expr]);

  useEffect(() => { memory.expr = expr; }, [expr]);
  useEffect(() => { memory.history = history; }, [history]);
  // 保險:輸入框在聚焦狀態下被移除時(切分頁),確保結束輸入狀態,避免視窗卡住不自動收起。重複呼叫無副作用
  useEffect(() => () => { if (focused.current) onInputFocus(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const copy = async (plain: string, display: string) => {
    try {
      await invoke("copy_text", { text: plain });
      onToast(`已複製 ${display}`, "info");
    } catch (e) {
      onToast(String(e));
    }
  };

  // Enter 或按「複製」:複製結果並記到歷史;算式保持選取,直接打字就能算下一題
  const commit = () => {
    if (!result.ok) {
      if (expr.trim()) onToast(result.message || "算式還沒打完");
      return;
    }
    copy(result.plain, result.display);
    const item = { id: memory.nextId++, expr: expr.trim(), display: result.display, plain: result.plain };
    setHistory((h) => [item, ...h.filter((x) => x.expr !== item.expr)].slice(0, MAX_HISTORY));
    if (focused.current) input.current?.select();
  };

  const reuse = (h: HistoryItem) => {
    setExpr(h.expr);
    input.current?.focus();
  };

  return (
    <section className="calc">
      <div className="calc-box">
        <input
          ref={input}
          className="calc-input"
          value={expr}
          maxLength={MAX_EXPR_LEN}
          placeholder="輸入算式,例如 1200*1.05"
          aria-label="算式"
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => setExpr(e.target.value)}
          onFocus={() => { focused.current = true; onInputFocus(true); }}
          onBlur={() => { focused.current = false; onInputFocus(false); }}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); commit(); }
            else if (e.key === "Escape") {
              // 第一次 Esc 清空算式,空白時再按 Esc 收起視窗(與搜尋框相同)
              if (expr) setExpr("");
              else { input.current?.blur(); invoke("hide_popup"); }
            }
          }}
        />
        <div className="calc-out" aria-live="polite">
          {result.ok ? (
            <>
              <span className="calc-value">= {result.display}</span>
              <button className="theme-btn" onClick={commit} title="複製結果(Enter)">複製</button>
            </>
          ) : !result.incomplete ? (
            <span className="calc-error">{result.message}</span>
          ) : (
            <span className="calc-hint">{expr.trim() ? "…" : "支援 + − × ÷ ( ) % ^,按 Enter 複製結果"}</span>
          )}
        </div>
      </div>

      {history.length > 0 && (
        <>
          <h2 className="calc-head">
            最近
            <button className="calc-clear" onClick={() => setHistory([])}>清除</button>
          </h2>
          <ul className="calc-history">
            {history.map((h) => (
              <li key={h.id}>
                <button className="calc-row" onClick={() => copy(h.plain, h.display)} title="點一下複製結果">
                  <span className="calc-expr">{h.expr}</span>
                  <span className="calc-eq">= {h.display}</span>
                </button>
                <button className="calc-reuse" onClick={() => reuse(h)} title="放回算式繼續算" aria-label={`把 ${h.expr} 放回算式`}>
                  <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                    <path d="M6 3.5L2.5 7 6 10.5M2.5 7H10a3.5 3.5 0 0 1 3.5 3.5v1" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** 螢幕取色:按下後視窗暫時收起,在螢幕上點一下取色(由後端的全螢幕覆蓋層處理),色碼自動複製 */
function ColorPicker({ onToast }: Pick<Props, "onToast">) {
  const [colors, setColors] = useState(memory.colors);
  const [busy, setBusy] = useState(false);

  useEffect(() => { memory.colors = colors; }, [colors]);
  useEffect(() => {
    const subs = [
      listen<{ hex: string; r: number; g: number; b: number }>("color-picked", (e) => {
        const c = { ...e.payload, id: memory.nextId++ };
        setColors((cs) => [c, ...cs.filter((x) => x.hex !== c.hex)].slice(0, MAX_COLORS));
        onToast(`已複製 ${c.hex}`, "info");
      }),
      listen<string>("color-pick-failed", (e) => onToast(String(e.payload))),
      // 取色結束(完成或取消)後視窗會重新出現
      listen("popup-shown", () => setBusy(false)),
    ];
    return () => subs.forEach((s) => s.then((f) => f()));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = () => {
    setBusy(true);
    invoke("pick_screen_color").catch((e) => { setBusy(false); onToast(String(e)); });
  };

  const copy = async (text: string) => {
    try {
      await invoke("copy_text", { text });
      onToast(`已複製 ${text}`, "info");
    } catch (e) {
      onToast(String(e));
    }
  };

  return (
    <section className="color">
      <button className="pick-btn" onClick={pick} disabled={busy}>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <path d="M11.2 2.3a1.7 1.7 0 0 1 2.5 2.5l-1.6 1.6.6.6-1 1-.6-.6-4.8 4.8H4.6v-1.7l4.8-4.8-.6-.6 1-1 .6.6z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
          <path d="M4.6 11.4L2.6 13.4" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
        從螢幕取色
      </button>
      <p className="pick-hint">按下後視窗會暫時收起,在螢幕上任何地方點一下就能取色,色碼會自動複製。Esc 或右鍵取消,方向鍵可以微調一格。</p>

      {colors.length > 0 && (
        <>
          <h2 className="calc-head">
            最近
            <button className="calc-clear" onClick={() => setColors([])}>清除</button>
          </h2>
          <ul className="color-list">
            {colors.map((c) => (
              <li key={c.id}>
                <span className="swatch" style={{ background: c.hex }} aria-hidden="true" />
                <button className="color-code" onClick={() => copy(c.hex)} title="複製 HEX">{c.hex}</button>
                <button className="color-code" onClick={() => copy(rgbText(c))} title="複製 RGB">{rgbText(c)}</button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** 螢幕取字:按下後視窗暫時收起,在螢幕上拖曳框選區域進行離線文字辨識,結果自動複製 */
function ScreenOcr({ onToast }: Pick<Props, "onToast">) {
  const [items, setItems] = useState(memory.ocrs);
  const [busy, setBusy] = useState(false);

  useEffect(() => { memory.ocrs = items; }, [items]);
  useEffect(() => {
    const subs = [
      listen<{ text: string }>("ocr-picked", (e) => {
        const text = e.payload.text;
        const item = { id: memory.nextId++, text };
        setItems((xs) => [item, ...xs.filter((x) => x.text !== text)].slice(0, MAX_OCRS));
        onToast(`已複製辨識文字(${[...text].length} 字)`, "info");
      }),
      listen<string>("ocr-failed", (e) => onToast(String(e.payload))),
      listen("popup-shown", () => setBusy(false)),
    ];
    return () => subs.forEach((s) => s.then((f) => f()));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = () => {
    setBusy(true);
    invoke("pick_screen_ocr").catch((e) => { setBusy(false); onToast(String(e)); });
  };

  const copy = async (text: string) => {
    try {
      await invoke("copy_text", { text });
      onToast("已複製", "info");
    } catch (e) {
      onToast(String(e));
    }
  };

  return (
    <section className="ocr">
      <button className="pick-btn" onClick={pick} disabled={busy}>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <path d="M2.5 5V3.5a1 1 0 0 1 1-1H5M11 2.5h1.5a1 1 0 0 1 1 1V5M13.5 11v1.5a1 1 0 0 1-1 1H11M5 13.5H3.5a1 1 0 0 1-1-1V11" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M5.5 6h5M8 6v4.8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        框選螢幕取字
      </button>
      <p className="pick-hint">按下後視窗會暫時收起,拖曳框選螢幕上的文字區域即可離線辨識並自動複製。Esc 或右鍵取消。</p>

      {items.length > 0 && (
        <>
          <h2 className="calc-head">
            最近
            <button className="calc-clear" onClick={() => setItems([])}>清除</button>
          </h2>
          <ul className="ocr-list">
            {items.map((it) => (
              <li key={it.id}>
                <button className="ocr-row" onClick={() => copy(it.text)} title="點一下再次複製">
                  <span className="ocr-text">{it.text}</span>
                  <span className="ocr-meta">{[...it.text].length.toLocaleString()} 字</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
