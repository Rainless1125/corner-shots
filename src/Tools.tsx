import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { evaluate, MAX_EXPR_LEN } from "./lib/calc";

interface HistoryItem {
  id: number;
  expr: string;
  display: string;
  plain: string;
}

const MAX_HISTORY = 20;

/**
 * 計算機的輸入與歷史只放在記憶體(不寫檔):切換分頁、收起視窗都還在,關閉程式後清空。
 * 放在模組層級,分頁切走時元件卸載也不會遺失。
 */
const memory = { expr: "", history: [] as HistoryItem[], nextId: 1 };

interface Props {
  onToast: (msg: string, kind?: "info" | "error") => void;
  /** 輸入框需要鍵盤:暫時讓視窗可取得焦點並暫停自動收起(與搜尋框相同) */
  onInputFocus: (on: boolean) => void;
}

/** 「工具」分頁。目前只有計算機,之後的小工具也放在這裡,以區塊區分。 */
export function ToolsView({ onToast, onInputFocus }: Props) {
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
    <div className="tools">
      <section className="calc">
        <h2>計算機</h2>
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
    </div>
  );
}
