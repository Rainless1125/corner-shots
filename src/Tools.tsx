import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { PixelCat } from "./PixelCat";
import { evaluate, MAX_EXPR_LEN } from "./lib/calc";
import {
  analyzeSlideContrast,
  formatRatio,
  formatRgb,
  formatRgbChannels,
  formatScaleSummary,
  generateSlideScale,
  parseHex,
  rgbToHex,
} from "./lib/colorPalette";

interface HistoryItem {
  id: number;
  expr: string;
  display: string;
  plain: string;
}

const MAX_HISTORY = 20;

export interface PickedColor {
  id: number;
  hex: string;
  r: number;
  g: number;
  b: number;
}

export interface SwatchItem {
  hex: string;
  name: string;
  r: number;
  g: number;
  b: number;
}

export interface PaletteItem {
  id: number;
  name: string;
  colors: SwatchItem[];
}

export const MAX_COLORS = 12;

export interface OcrItem {
  id: number;
  text: string;
}

export const MAX_OCRS = 12;

/**
 * 計算機的輸入與歷史、以及目前檢視中的色碼只放在記憶體(不寫檔):
 * 切換分頁、收起視窗都還在,關閉程式後清空。
 */
const memory = {
  expr: "",
  history: [] as HistoryItem[],
  nextId: 1,
  activeHex: null as string | null,
  lastPickedId: 0,
};

export type Tool = "calc" | "color" | "ocr" | "cat";
const TOOLS: { id: Tool; label: string }[] = [
  { id: "calc", label: "計算機" },
  { id: "color", label: "螢幕取色" },
  { id: "ocr", label: "螢幕取字" },
  { id: "cat", label: "療癒貓咪" },
];
const TOOL_KEY = "corner-shots.tool";
export const loadTool = (): Tool => {
  try {
    const v = localStorage.getItem(TOOL_KEY);
    return v === "color" || v === "ocr" || v === "cat" ? v : "calc";
  } catch { return "calc"; }
};
export const saveTool = (t: Tool) => {
  try { localStorage.setItem(TOOL_KEY, t); } catch { /* 無法儲存時只影響下次預設 */ }
};

const rgbText = (c: { r: number; g: number; b: number }) => `rgb(${c.r}, ${c.g}, ${c.b})`;

interface Props {
  active: boolean;
  tool: Tool;
  onSelectTool: (t: Tool) => void;
  colors: PickedColor[];
  onClearColors: () => void;
  palettes: PaletteItem[] | null;
  ocrs: OcrItem[];
  onClearOcrs: () => void;
  busy: boolean;
  onPickColor: () => void;
  onPickOcr: () => void;
  onToast: (msg: string, kind?: "info" | "error") => void;
  /** 輸入框需要鍵盤:暫時讓視窗可取得焦點並暫停自動收起(與搜尋框相同) */
  onInputFocus: (on: boolean) => void;
}

/** 「工具」分頁:上方小分頁切換各個工具(計算機、螢幕取色、螢幕取字、療癒貓咪) */
export function ToolsView({
  active, tool, onSelectTool, colors, onClearColors, palettes, ocrs, onClearOcrs, busy, onPickColor, onPickOcr, onToast, onInputFocus,
}: Props) {
  return (
    <div className="tools">
      <div className="tool-tabs" role="tablist" aria-label="工具">
        {TOOLS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tool === t.id} className={tool === t.id ? "on" : ""} onClick={() => onSelectTool(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {tool === "calc" ? (
        <Calculator onToast={onToast} onInputFocus={onInputFocus} />
      ) : tool === "color" ? (
        <ColorPicker
          colors={colors}
          onClear={onClearColors}
          palettes={palettes}
          busy={busy}
          onPick={onPickColor}
          onToast={onToast}
          onInputFocus={onInputFocus}
        />
      ) : tool === "ocr" ? (
        <ScreenOcr items={ocrs} onClear={onClearOcrs} busy={busy} onPick={onPickOcr} onToast={onToast} />
      ) : (
        <PixelCat active={active} onToast={onToast} onInputFocus={onInputFocus} />
      )}
    </div>
  );
}

function Calculator({ onToast, onInputFocus }: Pick<Props, "onToast" | "onInputFocus">) {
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

interface SaveDraft {
  hex: string;
  /** 既有的 paletteId,或 "new" 表示同時新建一組 */
  target: string;
  groupName: string;
  colorName: string;
}

/** 螢幕取色＋簡報色票庫＋自動同色系階調＋WCAG 對比度檢查 */
function ColorPicker({ colors, onClear, palettes, busy, onPick, onToast, onInputFocus }: {
  colors: PickedColor[];
  onClear: () => void;
  palettes: PaletteItem[] | null;
  busy: boolean;
  onPick: () => void;
  onToast: Props["onToast"];
  onInputFocus: Props["onInputFocus"];
}) {
  const paletteList = palettes ?? [];
  const [activeHex, setActiveHexState] = useState<string | null>(memory.activeHex ?? colors[0]?.hex ?? null);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualHex, setManualHex] = useState("");
  const [saveDraft, setSaveDraft] = useState<SaveDraft | null>(null);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [renameText, setRenameText] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const focused = useRef(false);
  const deleteTimer = useRef<number>();
  const manualInputRef = useRef<HTMLInputElement>(null);
  const groupInputRef = useRef<HTMLInputElement>(null);

  const setActiveHex = (hex: string | null) => {
    memory.activeHex = hex;
    setActiveHexState(hex);
  };

  const releaseFocus = () => {
    if (focused.current) {
      focused.current = false;
      onInputFocus(false);
    }
  };

  const fieldFocusProps = {
    onFocus: () => { focused.current = true; onInputFocus(true); },
    onBlur: () => { focused.current = false; onInputFocus(false); },
  };

  useEffect(() => () => {
    clearTimeout(deleteTimer.current);
    if (focused.current) onInputFocus(false);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // 每次螢幕取到新顏色,立即切換檢視區分析它的同色系階調與投影對比度
  useEffect(() => {
    const latest = colors[0];
    if (latest && latest.id !== memory.lastPickedId) {
      memory.lastPickedId = latest.id;
      setActiveHex(latest.hex);
    }
  }, [colors]);

  const activeRgb = useMemo(() => (activeHex ? parseHex(activeHex) : null), [activeHex]);
  const contrast = useMemo(() => (activeRgb ? analyzeSlideContrast(activeRgb) : null), [activeRgb]);
  const tones = useMemo(() => (activeRgb ? generateSlideScale(activeRgb) : null), [activeRgb]);
  const manualPreview = useMemo(() => parseHex(manualHex), [manualHex]);

  const copy = async (text: string, label?: string) => {
    try {
      await invoke("copy_text", { text });
      onToast(`已複製 ${label ?? text}`, "info");
    } catch (e) {
      onToast(String(e));
    }
  };

  const copyAndInspect = (text: string, hex: string, label?: string) => {
    setActiveHex(hex);
    void copy(text, label);
  };

  const applyManualHex = () => {
    const parsed = parseHex(manualHex);
    if (!parsed) {
      onToast("色碼格式錯誤,請輸入例如 #1D4ED8 或 #369");
      return;
    }
    const normalized = rgbToHex(parsed);
    setActiveHex(normalized);
    setManualHex("");
    setManualOpen(false);
    releaseFocus();
    onToast(`已載入色碼 ${normalized}`, "info");
  };

  const openSaveForm = (hex: string) => {
    setActiveHex(hex);
    setManualOpen(false);
    setCreatingGroup(false);
    setRenamingId(null);
    setSaveDraft({
      hex,
      target: paletteList.length > 0 ? String(paletteList[0].id) : "new",
      groupName: "",
      colorName: "",
    });
  };

  const submitSaveDraft = async () => {
    if (!saveDraft) return;
    try {
      let paletteId: number;
      if (saveDraft.target === "new") {
        const name = saveDraft.groupName.trim() || (paletteList.length === 0 ? "常用色票" : "");
        if (!name) {
          onToast("請輸入新色票組名稱");
          return;
        }
        const created = await invoke<PaletteItem>("create_palette", { name });
        paletteId = created.id;
      } else {
        paletteId = Number(saveDraft.target);
      }
      await invoke("add_palette_color", {
        paletteId,
        hex: saveDraft.hex,
        name: saveDraft.colorName.trim(),
      });
      setSaveDraft(null);
      releaseFocus();
      onToast(`已收藏 ${saveDraft.hex}`, "info");
    } catch (e) {
      onToast(String(e));
    }
  };

  const quickAddToPalette = async (palette: PaletteItem, hex: string) => {
    try {
      await invoke("add_palette_color", { paletteId: palette.id, hex, name: "" });
      onToast(`已存入「${palette.name}」`, "info");
    } catch (e) {
      onToast(String(e));
    }
  };

  const createGroup = async () => {
    const name = newGroupName.trim();
    if (!name) {
      onToast("請輸入色票組名稱");
      return;
    }
    try {
      await invoke("create_palette", { name });
      setNewGroupName("");
      setCreatingGroup(false);
      releaseFocus();
      onToast(`已建立色票組「${name}」`, "info");
    } catch (e) {
      onToast(String(e));
    }
  };

  const submitRename = async (id: number) => {
    const name = renameText.trim();
    if (!name) {
      onToast("請輸入色票組名稱");
      return;
    }
    try {
      await invoke("rename_palette", { id, name });
      setRenamingId(null);
      releaseFocus();
      onToast("已更新色票組名稱", "info");
    } catch (e) {
      onToast(String(e));
    }
  };

  const requestDeleteGroup = async (id: number) => {
    clearTimeout(deleteTimer.current);
    if (confirmDeleteId !== id) {
      setConfirmDeleteId(id);
      deleteTimer.current = window.setTimeout(() => setConfirmDeleteId(null), 3000);
      return;
    }
    setConfirmDeleteId(null);
    try {
      await invoke("delete_palette", { id });
      onToast("已刪除色票組", "info");
    } catch (e) {
      onToast(String(e));
    }
  };

  const removeSwatch = async (paletteId: number, hex: string) => {
    try {
      await invoke("remove_palette_color", { paletteId, hex });
      onToast(`已移除 ${hex}`, "info");
    } catch (e) {
      onToast(String(e));
    }
  };

  const clearRecent = () => {
    const inSaved = activeHex ? paletteList.some((p) => p.colors.some((c) => c.hex === activeHex)) : false;
    if (!inSaved) setActiveHex(null);
    onClear();
  };

  return (
    <section className="color">
      <div className="color-top">
        <button className="pick-btn" onClick={onPick} disabled={busy}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path d="M11.2 2.3a1.7 1.7 0 0 1 2.5 2.5l-1.6 1.6.6.6-1 1-.6-.6-4.8 4.8H4.6v-1.7l4.8-4.8-.6-.6 1-1 .6.6z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
            <path d="M4.6 11.4L2.6 13.4" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          </svg>
          從螢幕取色
        </button>
        <button
          type="button"
          className={`color-hex-toggle ${manualOpen ? "on" : ""}`}
          title="手動輸入 HEX 色碼分析同色系與對比度"
          onClick={() => {
            setManualOpen((v) => {
              const next = !v;
              if (next) setTimeout(() => manualInputRef.current?.focus(), 0);
              else releaseFocus();
              return next;
            });
          }}
        >
          # 色碼
        </button>
      </div>

      {manualOpen && (
        <form
          className="color-inline-form"
          onSubmit={(e) => { e.preventDefault(); applyManualHex(); }}
        >
          <span
            className="swatch-mini"
            style={{ background: manualPreview ? rgbToHex(manualPreview) : "transparent" }}
            aria-hidden="true"
          />
          <input
            ref={manualInputRef}
            className="color-input"
            value={manualHex}
            maxLength={12}
            placeholder="輸入色碼，例如 #1D4ED8"
            aria-label="輸入色碼"
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => setManualHex(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") { setManualOpen(false); releaseFocus(); } }}
            {...fieldFocusProps}
          />
          <button type="submit" className="theme-btn">套用</button>
          <button type="button" className="theme-btn" onClick={() => { setManualOpen(false); releaseFocus(); }}>取消</button>
        </form>
      )}

      {!activeRgb && colors.length === 0 && paletteList.length === 0 && (
        <p className="pick-hint">按下後視窗會暫時收起,在螢幕上任何地方點一下就能取色,色碼會自動複製。Esc 或右鍵取消,方向鍵可以微調一格。也可手動輸入色碼或建立常用簡報色票庫。</p>
      )}

      {activeRgb && activeHex && contrast && tones && (
        <div className="color-studio" aria-label="色票分析與同色系階調">
          <div className="studio-head">
            <span className="studio-swatch" style={{ background: activeHex }} aria-hidden="true" />
            <div className="studio-codes">
              <button
                type="button"
                className="studio-hex"
                aria-label="複製目前 HEX 色碼"
                title={`點一下複製 ${activeHex}(可直接貼入 PowerPoint 填色)`}
                onClick={() => copy(activeHex)}
              >
                {activeHex}
              </button>
              <button
                type="button"
                className="studio-rgb"
                aria-label="複製目前 RGB 數值"
                title={`點一下複製 ${formatRgb(activeRgb)}`}
                onClick={() => copy(formatRgb(activeRgb))}
              >
                {formatRgbChannels(activeRgb)}
              </button>
            </div>
            <button
              type="button"
              className="studio-fav"
              aria-label="收藏目前顏色"
              title="將目前顏色存到簡報色票庫"
              onClick={() => openSaveForm(activeHex)}
            >
              ★ 收藏
            </button>
          </div>

          <div className="contrast-box">
            <div className="contrast-row">
              <span className="contrast-verdict">投影建議：{contrast.recommendedLabel}</span>
              <div className="contrast-pills">
                <span
                  className={`contrast-pill ${contrast.recommended === "white" ? "is-best" : ""}`}
                  style={{ background: activeHex, color: "#FFFFFF" }}
                  title={`此底色配白字(#FFFFFF)對比度 ${formatRatio(contrast.whiteRatio)} (${contrast.whiteLevel})`}
                >
                  {contrast.recommended === "white" ? "✓ " : ""}白字 {formatRatio(contrast.whiteRatio)} {contrast.whiteLevel}
                </span>
                <span
                  className={`contrast-pill ${contrast.recommended === "black" ? "is-best" : ""}`}
                  style={{ background: activeHex, color: "#000000" }}
                  title={`此底色配黑字(#000000)對比度 ${formatRatio(contrast.blackRatio)} (${contrast.blackLevel})`}
                >
                  {contrast.recommended === "black" ? "✓ " : ""}黑字 {formatRatio(contrast.blackRatio)} {contrast.blackLevel}
                </span>
              </div>
            </div>
            <p className={`contrast-white-note ${contrast.readableOnWhite ? "ok" : "warn"}`}>
              {contrast.readableOnWhite
                ? `白底投影片當字色：${formatRatio(contrast.onWhiteRatio)} (${contrast.onWhiteLevel}，投影清楚)`
                : `白底投影片當字色：${formatRatio(contrast.onWhiteRatio)} 偏淡，建議改用下方「深色標題」`}
            </p>
          </div>

          <div className="tone-head">
            <span>簡報同色系階調</span>
            <button
              type="button"
              className="calc-clear"
              title="一次複製四階 HEX 與 RGB 色碼清單"
              onClick={() => copy(formatScaleSummary(tones), "同色系四階色碼")}
            >
              複製整組
            </button>
          </div>
          <div className="tone-grid">
            {tones.map((t) => (
              <button
                key={t.id}
                type="button"
                className="tone-card"
                aria-label={`複製 ${t.label} 色碼`}
                title={`${t.label} (${t.usage})\n點擊複製 ${t.hex} · Shift+點擊複製 ${formatRgb(t.rgb)}`}
                onClick={(e) => copy(e.shiftKey ? formatRgb(t.rgb) : t.hex)}
              >
                <span className="tone-chip" style={{ background: t.hex }} aria-hidden="true" />
                <span className="tone-label">{t.label}</span>
                <span className="tone-hex">{t.hex}</span>
              </button>
            ))}
          </div>

          <div
            className="slide-mini"
            style={{ background: tones[0].hex, borderColor: tones[1].hex }}
            aria-hidden="true"
          >
            <span className="slide-mini-bar" style={{ background: tones[2].hex }} />
            <span className="slide-mini-title" style={{ color: tones[3].hex }}>簡報資訊卡效果預覽</span>
            <span className="slide-mini-badge" style={{ background: tones[2].hex, color: contrast.recommendedHex }}>
              {contrast.recommended === "white" ? "白字標籤" : "黑字標籤"}
            </span>
          </div>
        </div>
      )}

      {saveDraft && (
        <form
          className="palette-save-form"
          aria-label="收藏到簡報色票庫"
          onSubmit={(e) => { e.preventDefault(); void submitSaveDraft(); }}
        >
          <div className="palette-save-top">
            <span className="swatch-mini" style={{ background: saveDraft.hex }} aria-hidden="true" />
            <b>收藏 {saveDraft.hex}</b>
            {paletteList.length > 0 && (
              <select
                className="color-select"
                aria-label="選擇色票組"
                value={saveDraft.target}
                onChange={(e) => setSaveDraft({ ...saveDraft, target: e.target.value })}
                {...fieldFocusProps}
              >
                {paletteList.map((p) => (
                  <option key={p.id} value={String(p.id)}>{p.name}</option>
                ))}
                <option value="new">＋ 新建色票組…</option>
              </select>
            )}
          </div>
          {saveDraft.target === "new" && (
            <input
              className="color-input"
              value={saveDraft.groupName}
              maxLength={40}
              placeholder={paletteList.length === 0 ? "色票組名稱(預設：常用色票)" : "新色票組名稱(如：客戶品牌色)"}
              aria-label="新色票組名稱"
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => setSaveDraft({ ...saveDraft, groupName: e.target.value })}
              onKeyDown={(e) => { if (e.key === "Escape") { setSaveDraft(null); releaseFocus(); } }}
              {...fieldFocusProps}
            />
          )}
          <div className="palette-save-row">
            <input
              className="color-input"
              value={saveDraft.colorName}
              maxLength={24}
              placeholder="顏色名稱(選填，如：公司主藍)"
              aria-label="顏色名稱"
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => setSaveDraft({ ...saveDraft, colorName: e.target.value })}
              onKeyDown={(e) => { if (e.key === "Escape") { setSaveDraft(null); releaseFocus(); } }}
              {...fieldFocusProps}
            />
            <button type="submit" className="theme-btn">儲存</button>
            <button type="button" className="theme-btn" onClick={() => { setSaveDraft(null); releaseFocus(); }}>取消</button>
          </div>
        </form>
      )}

      <div className="palettes-section">
        <h2 className="calc-head">
          常用色票庫
          <button
            type="button"
            className="calc-clear"
            onClick={() => {
              setCreatingGroup((v) => {
                const next = !v;
                if (next) setTimeout(() => groupInputRef.current?.focus(), 0);
                else releaseFocus();
                return next;
              });
            }}
          >
            + 新增組
          </button>
        </h2>

        {creatingGroup && (
          <form
            className="color-inline-form"
            onSubmit={(e) => { e.preventDefault(); void createGroup(); }}
          >
            <input
              ref={groupInputRef}
              className="color-input"
              value={newGroupName}
              maxLength={40}
              placeholder="色票組名稱，例如：公司品牌色"
              aria-label="色票組名稱"
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => setNewGroupName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") { setCreatingGroup(false); releaseFocus(); } }}
              {...fieldFocusProps}
            />
            <button type="submit" className="theme-btn">建立</button>
            <button type="button" className="theme-btn" onClick={() => { setCreatingGroup(false); releaseFocus(); }}>取消</button>
          </form>
        )}

        {paletteList.length === 0 ? (
          <p className="palette-empty-hint">尚未建立常用色票。取色後點 ★ 收藏，或點「+ 新增組」保存公司／客戶品牌色（重開軟體仍會保留）。</p>
        ) : (
          <div className="palette-groups">
            {paletteList.map((group) => {
              const canQuickAdd = !!activeHex && !group.colors.some((c) => c.hex === activeHex);
              return (
                <div key={group.id} className="palette-group">
                  <div className="palette-head">
                    {renamingId === group.id ? (
                      <form
                        className="palette-rename-form"
                        onSubmit={(e) => { e.preventDefault(); void submitRename(group.id); }}
                      >
                        <input
                          className="color-input"
                          value={renameText}
                          maxLength={40}
                          aria-label="修改色票組名稱"
                          spellCheck={false}
                          autoFocus
                          onChange={(e) => setRenameText(e.target.value)}
                          onKeyDown={(e) => { if (e.key === "Escape") { setRenamingId(null); releaseFocus(); } }}
                          {...fieldFocusProps}
                        />
                        <button type="submit" className="palette-mini-btn">確定</button>
                        <button type="button" className="palette-mini-btn" onClick={() => { setRenamingId(null); releaseFocus(); }}>取消</button>
                      </form>
                    ) : (
                      <>
                        <span className="palette-title">
                          {group.name}
                          <small>{group.colors.length}</small>
                        </span>
                        <div className="palette-head-actions">
                          {canQuickAdd && activeHex && (
                            <button
                              type="button"
                              className="palette-mini-btn"
                              title={`將目前色 ${activeHex} 直接存入「${group.name}」`}
                              onClick={() => void quickAddToPalette(group, activeHex)}
                            >
                              + 存目前色
                            </button>
                          )}
                          <button
                            type="button"
                            className="palette-icon-btn"
                            aria-label={`重新命名 ${group.name}`}
                            title="重新命名色票組"
                            onClick={() => { setRenamingId(group.id); setRenameText(group.name); }}
                          >
                            ✎
                          </button>
                          <button
                            type="button"
                            className={`palette-icon-btn ${confirmDeleteId === group.id ? "danger" : ""}`}
                            aria-label={`刪除色票組 ${group.name}`}
                            title={confirmDeleteId === group.id ? "再點一次確認刪除色票組" : "刪除色票組"}
                            onClick={() => void requestDeleteGroup(group.id)}
                          >
                            {confirmDeleteId === group.id ? "確認?" : "×"}
                          </button>
                        </div>
                      </>
                    )}
                  </div>

                  {group.colors.length === 0 ? (
                    <p className="palette-empty">尚無色票，取色或輸入色碼後點「+ 存目前色」加入</p>
                  ) : (
                    <ul className="palette-swatches">
                      {group.colors.map((sw) => (
                        <li key={sw.hex} className={`palette-item ${activeHex === sw.hex ? "is-active" : ""}`}>
                          <button
                            type="button"
                            className="palette-pick"
                            title="檢視此色的同色系階調與投影對比度"
                            aria-label={`檢視 ${sw.name || sw.hex}`}
                            onClick={() => setActiveHex(sw.hex)}
                          >
                            <span className="swatch-mini" style={{ background: sw.hex }} aria-hidden="true" />
                            {sw.name && <span className="palette-sw-name">{sw.name}</span>}
                          </button>
                          <button
                            type="button"
                            className="palette-code"
                            title={`複製 HEX ${sw.hex}`}
                            onClick={() => copyAndInspect(sw.hex, sw.hex)}
                          >
                            {sw.hex}
                          </button>
                          <button
                            type="button"
                            className="palette-code is-rgb"
                            title={`複製 ${rgbText(sw)}`}
                            aria-label={`複製 ${sw.name || sw.hex} 的 RGB`}
                            onClick={() => copyAndInspect(rgbText(sw), sw.hex)}
                          >
                            RGB
                          </button>
                          <button
                            type="button"
                            className="palette-del"
                            aria-label={`移除 ${sw.name || sw.hex}`}
                            title="從色票組移除"
                            onClick={() => void removeSwatch(group.id, sw.hex)}
                          >
                            ×
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {colors.length > 0 && (
        <>
          <h2 className="calc-head">
            最近
            <button className="calc-clear" onClick={clearRecent}>清除</button>
          </h2>
          <ul className="color-list">
            {colors.map((c) => (
              <li key={c.id} className={activeHex === c.hex ? "is-active" : ""}>
                <span
                  className="swatch"
                  style={{ background: c.hex }}
                  title="點選查看同色系階調與投影對比度"
                  onClick={() => setActiveHex(c.hex)}
                />
                <button className="color-code" onClick={() => copyAndInspect(c.hex, c.hex)} title="複製 HEX">{c.hex}</button>
                <button className="color-code" onClick={() => copyAndInspect(rgbText(c), c.hex)} title="複製 RGB">{rgbText(c)}</button>
                <button
                  type="button"
                  className="color-fav"
                  aria-label="收藏到常用色票庫"
                  title={`收藏 ${c.hex} 到常用色票庫`}
                  onClick={() => openSaveForm(c.hex)}
                >
                  ★
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** 螢幕取字:按下後視窗暫時收起,在螢幕上拖曳框選區域進行離線文字辨識,結果自動複製 */
function ScreenOcr({ items, onClear, busy, onPick, onToast }: {
  items: OcrItem[]; onClear: () => void; busy: boolean; onPick: () => void; onToast: Props["onToast"];
}) {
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
      <button className="pick-btn" onClick={onPick} disabled={busy}>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <path d="M2.5 5V3.5a1 1 0 0 1 1-1H5M11 2.5h1.5a1 1 0 0 1 1 1V5M13.5 11v1.5a1 1 0 0 1-1 1H11M5 13.5H3.5a1 1 0 0 1-1-1V11" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M5.5 6h5M8 6v4.8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        框選螢幕取字
      </button>
      <p className="pick-hint">按下後視窗會暫時收起,拖曳框選螢幕上的文字區域即可離線辨識並自動複製。Esc 或右鍵取消。也可在設定開啟全域快捷鍵直接取字。</p>

      {items.length > 0 && (
        <>
          <h2 className="calc-head">
            最近
            <button className="calc-clear" onClick={onClear}>清除</button>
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
