import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { loadTheme, resolveDark } from "./lib/theme";
import {
  BEAUTIFY_PRESETS,
  BG_STYLES,
  DEFAULT_BEAUTIFY,
  EDITOR_COLORS,
  computeFrameLayout,
  hasTextBg,
  hitTestAnnotation,
  hitTestHandle,
  isMeaningfulAnnotation,
  nextStepNumber,
  normalizeBox,
  renderComposition,
  resizeAnnotation,
  snapLinePoint,
  snapRectEnd,
  translateAnnotation,
  type Annotation,
  type BeautifyConfig,
  type BgStyle,
  type HandleId,
  type StrokeSize,
  type ToolId,
} from "./lib/editorEngine";

interface EditorImageInfo {
  rev: number;
  name: string;
  width: number;
  height: number;
}

interface TextDraft {
  /** null 表示新增文字標籤;數字表示編輯既有文字標註的索引 */
  editIndex: number | null;
  imgX: number;
  imgY: number;
  leftPct: number;
  topPct: number;
  value: string;
}

interface HistoryState {
  past: Annotation[][];
  present: Annotation[];
  future: Annotation[][];
}

type TransformOp =
  | { kind: "move"; index: number; startX: number; startY: number; origin: Annotation; before: Annotation[]; changed: boolean }
  | { kind: "resize"; index: number; handle: HandleId; origin: Annotation; before: Annotation[]; changed: boolean };

const MAX_HISTORY = 60;
const EMPTY_HISTORY: HistoryState = { past: [], present: [], future: [] };
const BEAUTIFY_KEY = "corner-shots.editor.beautify";
const TEXT_BG_KEY = "corner-shots.editor.textBg";

function loadTextBg(): boolean {
  try {
    return localStorage.getItem(TEXT_BG_KEY) !== "0";
  } catch {
    return true;
  }
}

function saveTextBg(on: boolean) {
  try { localStorage.setItem(TEXT_BG_KEY, on ? "1" : "0"); } catch { /* ignore */ }
}

function loadBeautify(): BeautifyConfig {
  try {
    const raw = localStorage.getItem(BEAUTIFY_KEY);
    if (!raw) return DEFAULT_BEAUTIFY;
    const parsed = JSON.parse(raw) as Partial<BeautifyConfig>;
    return {
      preset: parsed.preset ?? "none",
      padding: typeof parsed.padding === "number" ? parsed.padding : DEFAULT_BEAUTIFY.padding,
      radius: typeof parsed.radius === "number" ? parsed.radius : DEFAULT_BEAUTIFY.radius,
      shadow: typeof parsed.shadow === "number" ? parsed.shadow : DEFAULT_BEAUTIFY.shadow,
      border: typeof parsed.border === "boolean" ? parsed.border : DEFAULT_BEAUTIFY.border,
      bg: parsed.bg ?? DEFAULT_BEAUTIFY.bg,
    };
  } catch {
    return DEFAULT_BEAUTIFY;
  }
}

function saveBeautify(cfg: BeautifyConfig) {
  try { localStorage.setItem(BEAUTIFY_KEY, JSON.stringify(cfg)); } catch { /* ignore */ }
}

function defaultEditedName(): string {
  const d = new Date();
  const p2 = (n: number) => String(n).padStart(2, "0");
  return `edit_${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}.png`;
}

function cursorForHandle(handle: HandleId): string {
  if (handle === "nw" || handle === "se") return "nwse-resize";
  if (handle === "ne" || handle === "sw") return "nesw-resize";
  return "grab";
}

function sameAnnotation(a: Annotation, b: Annotation): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

const TOOLS: { id: ToolId; label: string; key: string; hint: string }[] = [
  { id: "select", label: "選取", key: "V", hint: "選取並拖曳移動、縮放、改色或刪除單一標註；雙擊文字可修改" },
  { id: "rect", label: "框選", key: "1", hint: "畫重點方框 (按住 Shift 畫正方形)" },
  { id: "arrow", label: "箭頭", key: "2", hint: "畫指向箭頭 (按住 Shift 鎖定 45°)" },
  { id: "mosaic", label: "馬賽克", key: "3", hint: "框選遮蔽敏感資訊" },
  { id: "step", label: "編號", key: "4", hint: "點擊依序加上 ① ② ③ 步驟標記" },
  { id: "highlight", label: "螢光", key: "5", hint: "半透明螢光標記文字或欄位" },
  { id: "text", label: "文字", key: "6", hint: "點擊畫面加上醒目文字標籤" },
];

const SIZES: { id: StrokeSize; label: string }[] = [
  { id: "sm", label: "細" },
  { id: "md", label: "中" },
  { id: "lg", label: "粗" },
];

function ToolIcon({ id }: { id: ToolId }) {
  const p = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (id) {
    case "select":
      return (
        <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
          <path d="M3.5 2.5L12.5 8l-4 .9-1.7 4.1z" fill="currentColor" stroke="currentColor" strokeWidth="1" strokeLinejoin="round" />
        </svg>
      );
    case "rect":
      return <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><rect x="2.5" y="3.5" width="11" height="9" rx="1.6" {...p} /></svg>;
    case "arrow":
      return <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M3 13L12.5 3.5M7 3.5h5.5V9" {...p} /></svg>;
    case "mosaic":
      return (
        <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
          <rect x="2.5" y="2.5" width="3.7" height="3.7" fill="currentColor" opacity="0.9" />
          <rect x="6.2" y="2.5" width="3.6" height="3.7" fill="currentColor" opacity="0.35" />
          <rect x="9.8" y="2.5" width="3.7" height="3.7" fill="currentColor" opacity="0.7" />
          <rect x="2.5" y="6.2" width="3.7" height="3.6" fill="currentColor" opacity="0.35" />
          <rect x="6.2" y="6.2" width="3.6" height="3.6" fill="currentColor" opacity="0.9" />
          <rect x="9.8" y="6.2" width="3.7" height="3.6" fill="currentColor" opacity="0.4" />
          <rect x="2.5" y="9.8" width="3.7" height="3.7" fill="currentColor" opacity="0.7" />
          <rect x="6.2" y="9.8" width="3.6" height="3.7" fill="currentColor" opacity="0.35" />
          <rect x="9.8" y="9.8" width="3.7" height="3.7" fill="currentColor" opacity="0.9" />
        </svg>
      );
    case "step":
      return (
        <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
          <circle cx="8" cy="8" r="5.8" {...p} />
          <path d="M8 5.2v5.6M6.8 6.4L8 5.2" {...p} />
        </svg>
      );
    case "highlight":
      return (
        <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
          <rect x="2" y="5.2" width="12" height="5.6" rx="1.8" fill="currentColor" opacity="0.38" />
          <path d="M3.5 8h9" {...p} />
        </svg>
      );
    case "text":
      return <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M3.5 4h9M8 4v8.5M6 12.5h4" {...p} /></svg>;
  }
}

export default function Editor() {
  const [info, setInfo] = useState<EditorImageInfo | null>(null);
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [tool, setTool] = useState<ToolId>("rect");
  const [color, setColor] = useState<string>(EDITOR_COLORS[0].hex);
  const [size, setSize] = useState<StrokeSize>("md");
  const [textBg, setTextBg] = useState<boolean>(loadTextBg);
  const [beautify, setBeautify] = useState<BeautifyConfig>(loadBeautify);

  const [history, setHistory] = useState<HistoryState>(EMPTY_HISTORY);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [draft, setDraft] = useState<Annotation | null>(null);
  const [textDraft, setTextDraft] = useState<TextDraft | null>(null);
  const [selectCursor, setSelectCursor] = useState<string>("default");

  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const outCanvasRef = useRef<HTMLCanvasElement>(null);
  const workCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const transformRef = useRef<TransformOp | null>(null);
  const textInputRef = useRef<HTMLTextAreaElement>(null);
  const statusTimerRef = useRef<number>();

  const annotations = history.present;

  const flashStatus = useCallback((kind: "ok" | "error", text: string) => {
    setStatus({ kind, text });
    clearTimeout(statusTimerRef.current);
    statusTimerRef.current = window.setTimeout(() => setStatus(null), 3500);
  }, []);

  useEffect(() => () => clearTimeout(statusTimerRef.current), []);

  // 主題同步(與設定視窗相同)
  useEffect(() => {
    const syncTheme = () => {
      document.documentElement.dataset.theme = resolveDark(loadTheme()) ? "dark" : "light";
    };
    syncTheme();
    const onStorage = (e: StorageEvent) => { if (e.key === "corner-shots.theme") syncTheme(); };
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    window.addEventListener("storage", onStorage);
    mq.addEventListener("change", syncTheme);
    const unTheme = listen<boolean>("theme-changed", (e) => {
      document.documentElement.dataset.theme = e.payload ? "dark" : "light";
    });
    return () => {
      window.removeEventListener("storage", onStorage);
      mq.removeEventListener("change", syncTheme);
      unTheme.then((f) => f());
    };
  }, []);

  // 載入原圖資訊與監聽切換新圖事件
  const acceptNewImage = useCallback((next: EditorImageInfo | null) => {
    setInfo(next);
    setHistory(EMPTY_HISTORY);
    setSelectedIdx(null);
    setDraft(null);
    setTextDraft(null);
    setLoadError(null);
    setStatus(null);
  }, []);

  useEffect(() => {
    invoke<EditorImageInfo | null>("get_editor_image")
      .then(acceptNewImage)
      .catch((e) => setLoadError(String(e)));
    const un = listen<EditorImageInfo>("editor-image-changed", (e) => acceptNewImage(e.payload));
    return () => { un.then((f) => f()); };
  }, [acceptNewImage]);

  // 透過 thumb://editor-<rev> 載入完整解析度無損原圖(crossOrigin=anonymous 避免污染 canvas)
  useEffect(() => {
    if (!info) {
      setLoadedImg(null);
      return;
    }
    let cancelled = false;
    setLoadedImg(null);
    setLoadError(null);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => { if (!cancelled) setLoadedImg(img); };
    img.onerror = () => { if (!cancelled) setLoadError("無法載入圖片內容"); };
    img.src = convertFileSrc(`editor-${info.rev}`, "thumb");
    return () => { cancelled = true; };
  }, [info]);

  const imgW = loadedImg?.naturalWidth || info?.width || 1;
  const imgH = loadedImg?.naturalHeight || info?.height || 1;
  const layout = useMemo(() => computeFrameLayout(imgW, imgH, beautify), [imgW, imgH, beautify]);
  const nextStep = useMemo(() => nextStepNumber(annotations), [annotations]);

  const validSelected = selectedIdx !== null && selectedIdx >= 0 && selectedIdx < annotations.length ? selectedIdx : null;
  const selectedItem = validSelected !== null ? annotations[validSelected] : null;

  // 每次標註、選取狀態、拖曳草稿或簡報美化參數變動時即時重繪畫布
  useEffect(() => {
    const out = outCanvasRef.current;
    if (!out || !loadedImg) return;
    if (!workCanvasRef.current) workCanvasRef.current = document.createElement("canvas");
    renderComposition(out, workCanvasRef.current, loadedImg, imgW, imgH, annotations, draft, beautify, validSelected);
  }, [loadedImg, imgW, imgH, annotations, draft, beautify, validSelected]);

  const textOpen = textDraft !== null;
  useLayoutEffect(() => {
    if (textOpen) textInputRef.current?.focus();
  }, [textOpen]);

  // 推入一筆新的歷史快照(供復原/重做)
  const commitHistory = useCallback((nextPresent: Annotation[]) => {
    setHistory((h) => ({
      past: [...h.past.slice(-(MAX_HISTORY - 1)), h.present],
      present: nextPresent,
      future: [],
    }));
  }, []);

  const updateBeautify = (next: BeautifyConfig) => {
    setBeautify(next);
    saveBeautify(next);
  };

  const patchBeautify = (partial: Partial<BeautifyConfig>) => {
    const next: BeautifyConfig = { ...beautify, ...partial, preset: "custom" };
    // 使用者從原圖(留白 0)直接拉陰影或換背景底色時,自動補上基本留白讓效果立刻可見
    if (
      partial.padding === undefined &&
      beautify.padding === 0 &&
      ((partial.shadow !== undefined && partial.shadow > 0) || (partial.bg !== undefined && partial.bg !== "transparent"))
    ) {
      next.padding = 24;
    }
    updateBeautify(next);
  };

  const syncToolbarTo = (a: Annotation) => {
    if ("color" in a) setColor(a.color);
    if ("size" in a) setSize(a.size);
    if (a.kind === "text") setTextBg(hasTextBg(a));
  };

  const selectTool = useCallback((next: ToolId) => {
    setTool(next);
    if (next !== "select") setSelectedIdx(null);
    if (next === "text") setTextBg(loadTextBg());
    if (next === "highlight") {
      setColor((c) => (c === "#18181B" || c === "#FFFFFF" ? "#FACC15" : c));
    }
  }, []);

  const chooseColor = (hex: string) => {
    setColor(hex);
    if (validSelected !== null) {
      const cur = annotations[validSelected];
      if ("color" in cur && cur.color !== hex) {
        const next = annotations.map((a, i) => (i === validSelected ? { ...cur, color: hex } : a));
        commitHistory(next);
      }
    }
  };

  const chooseSize = (s: StrokeSize) => {
    setSize(s);
    if (validSelected !== null) {
      const cur = annotations[validSelected];
      if ("size" in cur && cur.size !== s) {
        const next = annotations.map((a, i) => (i === validSelected ? { ...cur, size: s } : a));
        commitHistory(next);
      }
    }
  };

  const chooseTextBg = (bg: boolean) => {
    setTextBg(bg);
    saveTextBg(bg);
    if (validSelected !== null) {
      const cur = annotations[validSelected];
      if (cur.kind === "text" && hasTextBg(cur) !== bg) {
        const next = annotations.map((a, i) => (i === validSelected ? { ...cur, bg } : a));
        commitHistory(next);
      }
    }
  };

  const commitAnnotation = useCallback((a: Annotation) => {
    if (!isMeaningfulAnnotation(a, layout.scale)) return;
    setHistory((h) => ({
      past: [...h.past.slice(-(MAX_HISTORY - 1)), h.present],
      present: [...h.present, a],
      future: [],
    }));
  }, [layout.scale]);

  const commitTextDraft = useCallback((): Annotation[] => {
    if (!textDraft) return annotations;
    const trimmed = textDraft.value.trim();
    const editIdx = textDraft.editIndex;
    setTextDraft(null);
    if (editIdx !== null && editIdx >= 0 && editIdx < annotations.length) {
      const cur = annotations[editIdx];
      if (cur.kind !== "text") return annotations;
      if (!trimmed) {
        // 清空內容等同刪除這筆文字標籤
        const next = annotations.filter((_, i) => i !== editIdx);
        commitHistory(next);
        setSelectedIdx(null);
        return next;
      }
      if (trimmed === cur.text && hasTextBg(cur) === textBg) return annotations;
      const next = annotations.map((a, i) => (i === editIdx ? { ...cur, text: trimmed, bg: textBg } : a));
      commitHistory(next);
      return next;
    }
    if (!trimmed) return annotations;
    const item: Annotation = { kind: "text", x: textDraft.imgX, y: textDraft.imgY, text: trimmed, color, size, bg: textBg };
    const next = [...annotations, item];
    commitHistory(next);
    return next;
  }, [textDraft, annotations, color, size, textBg, commitHistory]);

  const deleteSelected = useCallback(() => {
    if (validSelected === null) return;
    const next = annotations.filter((_, i) => i !== validSelected);
    commitHistory(next);
    setSelectedIdx(null);
  }, [validSelected, annotations, commitHistory]);

  const undo = useCallback(() => {
    setTextDraft(null);
    setHistory((h) => {
      if (h.past.length === 0) return h;
      const prev = h.past[h.past.length - 1];
      setSelectedIdx((idx) => (idx !== null && idx < prev.length ? idx : null));
      return {
        past: h.past.slice(0, -1),
        present: prev,
        future: [h.present, ...h.future.slice(0, MAX_HISTORY - 1)],
      };
    });
  }, []);

  const redo = useCallback(() => {
    setTextDraft(null);
    setHistory((h) => {
      if (h.future.length === 0) return h;
      const next = h.future[0];
      setSelectedIdx((idx) => (idx !== null && idx < next.length ? idx : null));
      return {
        past: [...h.past.slice(-(MAX_HISTORY - 1)), h.present],
        present: next,
        future: h.future.slice(1),
      };
    });
  }, []);

  const clearAll = () => {
    setTextDraft(null);
    setDraft(null);
    setSelectedIdx(null);
    if (annotations.length > 0) commitHistory([]);
  };

  const measureCtx = () => workCanvasRef.current?.getContext("2d") ?? null;

  // 將滑鼠座標換算回原圖像素座標(自動扣除簡報留白與 CSS 縮放)
  const pointerToImage = (e: React.PointerEvent<HTMLCanvasElement> | React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = outCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const outX = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * canvas.width;
    const outY = ((e.clientY - rect.top) / Math.max(rect.height, 1)) * canvas.height;
    return {
      x: Math.max(0, Math.min(imgW, outX - layout.imgX)),
      y: Math.max(0, Math.min(imgH, outY - layout.imgY)),
      leftPct: Math.max(4, Math.min(82, ((e.clientX - rect.left) / Math.max(rect.width, 1)) * 100)),
      topPct: Math.max(4, Math.min(84, ((e.clientY - rect.top) / Math.max(rect.height, 1)) * 100)),
    };
  };

  const buildDragAnnotation = (x1: number, y1: number, x2: number, y2: number, shift: boolean): Annotation | null => {
    if (tool === "arrow") {
      const end = snapLinePoint(x1, y1, x2, y2, shift);
      return {
        kind: "arrow",
        x1,
        y1,
        x2: Math.max(0, Math.min(imgW, end.x)),
        y2: Math.max(0, Math.min(imgH, end.y)),
        color,
        size,
      };
    }
    if (tool === "rect" || tool === "mosaic" || tool === "highlight") {
      const end = tool === "rect" ? snapRectEnd(x1, y1, x2, y2, shift) : { x: x2, y: y2 };
      const box = normalizeBox(x1, y1, end.x, end.y, imgW, imgH);
      if (tool === "rect") return { kind: "rect", ...box, color, size };
      if (tool === "mosaic") return { kind: "mosaic", ...box, size };
      return { kind: "highlight", ...box, color };
    }
    return null;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || !loadedImg) return;
    if (textDraft) commitTextDraft();
    const pt = pointerToImage(e);

    if (tool === "select") {
      // 1. 優先檢查目前選中物件的控制點(調整大小/箭頭端點)
      if (validSelected !== null) {
        const sel = annotations[validSelected];
        const handle = hitTestHandle(sel, pt.x, pt.y, layout.scale);
        if (handle) {
          e.currentTarget.setPointerCapture(e.pointerId);
          transformRef.current = {
            kind: "resize",
            index: validSelected,
            handle,
            origin: sel,
            before: annotations,
            changed: false,
          };
          return;
        }
      }
      // 2. 檢查是否點中任一標註 → 選取並開始拖曳移動
      const hit = hitTestAnnotation(annotations, pt.x, pt.y, layout.scale, measureCtx());
      if (hit !== null) {
        const target = annotations[hit];
        setSelectedIdx(hit);
        syncToolbarTo(target);
        e.currentTarget.setPointerCapture(e.pointerId);
        transformRef.current = {
          kind: "move",
          index: hit,
          startX: pt.x,
          startY: pt.y,
          origin: target,
          before: annotations,
          changed: false,
        };
      } else {
        setSelectedIdx(null);
      }
      return;
    }

    if (tool === "step") {
      commitAnnotation({ kind: "step", x: pt.x, y: pt.y, num: nextStep, color, size });
      return;
    }
    if (tool === "text") {
      e.preventDefault();
      setTextDraft({ editIndex: null, imgX: pt.x, imgY: pt.y, leftPct: pt.leftPct, topPct: pt.topPct, value: "" });
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = { x: pt.x, y: pt.y };
    setDraft(buildDragAnnotation(pt.x, pt.y, pt.x, pt.y, e.shiftKey));
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!loadedImg) return;
    const pt = pointerToImage(e);

    // 選取模式中正在拖曳移動或調整大小
    const op = transformRef.current;
    if (op) {
      const updated =
        op.kind === "move"
          ? translateAnnotation(op.origin, pt.x - op.startX, pt.y - op.startY, imgW, imgH, layout.scale, measureCtx())
          : resizeAnnotation(op.origin, op.handle, pt.x, pt.y, imgW, imgH, e.shiftKey);
      if (!sameAnnotation(op.origin, updated)) op.changed = true;
      setHistory((h) => ({
        ...h,
        present: op.before.map((item, i) => (i === op.index ? updated : item)),
      }));
      return;
    }

    // 選取模式懸停:動態顯示對應滑鼠游標
    if (tool === "select") {
      if (validSelected !== null) {
        const handle = hitTestHandle(annotations[validSelected], pt.x, pt.y, layout.scale);
        if (handle) {
          setSelectCursor(cursorForHandle(handle));
          return;
        }
      }
      const hit = hitTestAnnotation(annotations, pt.x, pt.y, layout.scale, measureCtx());
      setSelectCursor(hit !== null ? "move" : "default");
      return;
    }

    const start = dragStartRef.current;
    if (!start) return;
    setDraft(buildDragAnnotation(start.x, start.y, pt.x, pt.y, e.shiftKey));
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const op = transformRef.current;
    if (op) {
      transformRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      // 拖曳確實改變位置/大小才寫入一筆復原紀錄
      if (op.changed) {
        setHistory((h) => ({
          past: [...h.past.slice(-(MAX_HISTORY - 1)), op.before],
          present: h.present,
          future: [],
        }));
      }
      return;
    }

    const start = dragStartRef.current;
    if (!start) return;
    dragStartRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const pt = pointerToImage(e);
    const final = buildDragAnnotation(start.x, start.y, pt.x, pt.y, e.shiftKey);
    setDraft(null);
    if (final) commitAnnotation(final);
  };

  // 選取模式下雙擊文字標籤 → 就地重新編輯文字
  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (tool !== "select" || !loadedImg) return;
    const pt = pointerToImage(e);
    const hit = hitTestAnnotation(annotations, pt.x, pt.y, layout.scale, measureCtx());
    if (hit === null) return;
    const item = annotations[hit];
    if (item.kind !== "text") return;
    setSelectedIdx(hit);
    syncToolbarTo(item);
    setTextDraft({
      editIndex: hit,
      imgX: item.x,
      imgY: item.y,
      leftPct: pt.leftPct,
      topPct: pt.topPct,
      value: item.text,
    });
  };

  const exportPngBase64 = useCallback((): string | null => {
    const out = outCanvasRef.current;
    if (!out || !loadedImg) return null;
    // 若使用者正輸入文字尚未按確定,匯出前自動納入
    const finalList = textDraft ? commitTextDraft() : annotations;
    if (!workCanvasRef.current) workCanvasRef.current = document.createElement("canvas");
    // 匯出時 selectedIndex 一律傳 null,避免把藍色選取框印進成品
    renderComposition(out, workCanvasRef.current, loadedImg, imgW, imgH, finalList, null, beautify, null);
    const url = out.toDataURL("image/png");
    // 立即把畫布預覽上的選取框補繪回來
    if (validSelected !== null && validSelected < finalList.length) {
      renderComposition(out, workCanvasRef.current, loadedImg, imgW, imgH, finalList, null, beautify, validSelected);
    }
    return url;
  }, [loadedImg, textDraft, commitTextDraft, annotations, imgW, imgH, beautify, validSelected]);

  const copyImage = useCallback(async () => {
    if (busy) return;
    const pngBase64 = exportPngBase64();
    if (!pngBase64) return;
    setBusy(true);
    try {
      await invoke("copy_edited_image", { pngBase64 });
      flashStatus("ok", "已複製圖片，直接到簡報按 Ctrl+V 貼上");
    } catch (e) {
      flashStatus("error", String(e));
    } finally {
      setBusy(false);
    }
  }, [busy, exportPngBase64, flashStatus]);

  const saveToShots = useCallback(async () => {
    if (busy) return;
    const pngBase64 = exportPngBase64();
    if (!pngBase64) return;
    setBusy(true);
    try {
      const name = await invoke<string>("save_edited_image_to_screenshots", { pngBase64 });
      flashStatus("ok", `已存到截圖資料夾：${name}`);
    } catch (e) {
      flashStatus("error", String(e));
    } finally {
      setBusy(false);
    }
  }, [busy, exportPngBase64, flashStatus]);

  const saveAs = useCallback(async () => {
    if (busy) return;
    const pngBase64 = exportPngBase64();
    if (!pngBase64) return;
    setBusy(true);
    try {
      const dest = await saveDialog({
        title: "另存編修後的圖片",
        defaultPath: defaultEditedName(),
        filters: [
          { name: "PNG 圖片(保留透明背景)", extensions: ["png"] },
          { name: "JPEG 圖片", extensions: ["jpg", "jpeg"] },
        ],
      });
      if (!dest) return;
      const name = await invoke<string>("save_edited_image_as", { pngBase64, path: dest });
      flashStatus("ok", `已另存圖片：${name}`);
    } catch (e) {
      flashStatus("error", String(e));
    } finally {
      setBusy(false);
    }
  }, [busy, exportPngBase64, flashStatus]);

  // 快捷鍵:V/1~6 切工具、Ctrl+Z/Y 復原重做、Ctrl+C 複製、Ctrl+S 另存、Delete 刪選取、方向鍵微調
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
      if (inInput) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === "z" && !e.shiftKey) { e.preventDefault(); undo(); return; }
        if ((k === "z" && e.shiftKey) || k === "y") { e.preventDefault(); redo(); return; }
        if (k === "c") { e.preventDefault(); void copyImage(); return; }
        if (k === "s") { e.preventDefault(); void saveAs(); return; }
      }
      if (!mod && !e.altKey) {
        const upper = e.key.toUpperCase();
        const matched = TOOLS.find((t) => t.key === upper);
        if (matched) { selectTool(matched.id); return; }
        if ((e.key === "Delete" || e.key === "Backspace") && validSelected !== null) {
          e.preventDefault();
          deleteSelected();
          return;
        }
        if (validSelected !== null && (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight")) {
          e.preventDefault();
          const step = e.shiftKey ? 10 : 2;
          const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
          const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
          const cur = annotations[validSelected];
          const moved = translateAnnotation(cur, dx, dy, imgW, imgH, layout.scale, measureCtx());
          if (!sameAnnotation(cur, moved)) {
            commitHistory(annotations.map((a, i) => (i === validSelected ? moved : a)));
          }
          return;
        }
        if (e.key === "Escape") {
          dragStartRef.current = null;
          transformRef.current = null;
          setDraft(null);
          setSelectedIdx(null);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo, copyImage, saveAs, selectTool, validSelected, deleteSelected, annotations, imgW, imgH, layout.scale, commitHistory]);

  const activePresetDesc = BEAUTIFY_PRESETS.find((p) => p.id === beautify.preset)?.desc ?? "已自訂簡報外框參數";

  return (
    <div className="editor">
      <header className="ed-top">
        <div className="ed-group" role="toolbar" aria-label="標註工具">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`ed-tool ${tool === t.id ? "on" : ""}`}
              title={`${t.label} (${t.key}) — ${t.hint}`}
              aria-pressed={tool === t.id}
              onClick={() => selectTool(t.id)}
            >
              <ToolIcon id={t.id} />
              <span>{t.id === "step" ? `${t.label} #${nextStep}` : t.label}</span>
            </button>
          ))}
        </div>

        <div className="ed-sep" />

        <div className="ed-group" aria-label="標註顏色">
          {EDITOR_COLORS.map((c) => (
            <button
              key={c.hex}
              type="button"
              className={`ed-swatch ${color === c.hex ? "on" : ""}`}
              style={{ background: c.hex }}
              title={c.label}
              aria-label={c.label}
              aria-pressed={color === c.hex}
              onClick={() => chooseColor(c.hex)}
            />
          ))}
        </div>

        <div className="ed-group ed-sizes" role="radiogroup" aria-label="線條與字級大小">
          {SIZES.map((s) => (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={size === s.id}
              className={size === s.id ? "on" : ""}
              onClick={() => chooseSize(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>

        {(tool === "text" || selectedItem?.kind === "text") && (() => {
          const activeTextBg = !textDraft && selectedItem?.kind === "text" ? hasTextBg(selectedItem) : textBg;
          return (
            <div className="ed-group ed-sizes" role="radiogroup" aria-label="文字背景樣式">
              <button
                type="button"
                role="radio"
                aria-checked={activeTextBg}
                className={activeTextBg ? "on" : ""}
                title="實心膠囊底色，壓在複雜截圖上最醒目"
                onClick={() => chooseTextBg(true)}
              >
                底色
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={!activeTextBg}
                className={!activeTextBg ? "on" : ""}
                title="無底色透明純文字（所選顏色即字色，附微描邊提升可讀性）"
                onClick={() => chooseTextBg(false)}
              >
                純字
              </button>
            </div>
          );
        })()}

        <div className="ed-spacer" />

        <div className="ed-group">
          {selectedItem && (
            <button type="button" className="ed-btn danger" onClick={deleteSelected} title="刪除選中標註 (Delete)">刪除</button>
          )}
          <button type="button" className="ed-btn" onClick={undo} disabled={history.past.length === 0} title="復原 (Ctrl+Z)">復原</button>
          <button type="button" className="ed-btn" onClick={redo} disabled={history.future.length === 0} title="重做 (Ctrl+Y)">重做</button>
          <button type="button" className="ed-btn" onClick={clearAll} disabled={annotations.length === 0 && !textDraft} title="清除全部標註">清除</button>
        </div>
      </header>

      <div className="ed-main">
        <div className="ed-stage">
          {loadError ? (
            <p className="hint">{loadError}</p>
          ) : !info ? (
            <p className="hint">尚未載入圖片，請從「截圖」或「剪貼」圖片右鍵開啟標註視窗。</p>
          ) : !loadedImg ? (
            <p className="hint">載入原圖中…</p>
          ) : (
            <div className="ed-canvas-wrap">
              <canvas
                ref={outCanvasRef}
                className={`ed-canvas tool-${tool}`}
                style={tool === "select" ? { cursor: selectCursor } : undefined}
                onMouseDown={(e) => { if (tool === "text") e.preventDefault(); }}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onDoubleClick={onDoubleClick}
              />
              {textDraft && (
                <div className="ed-text-pop" style={{ left: `${textDraft.leftPct}%`, top: `${textDraft.topPct}%` }}>
                  <textarea
                    ref={textInputRef}
                    rows={2}
                    className="ed-text-input"
                    placeholder="輸入標註文字 (Enter 確定)"
                    value={textDraft.value}
                    onChange={(e) => setTextDraft({ ...textDraft, value: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); commitTextDraft(); }
                      if (e.key === "Escape") { e.preventDefault(); setTextDraft(null); }
                    }}
                  />
                  <div className="ed-text-actions">
                    <label className="ed-text-bg-opt" title="取消勾選即可打出無底色純文字">
                      <input
                        type="checkbox"
                        aria-label="文字加上底色"
                        checked={textBg}
                        onChange={(e) => chooseTextBg(e.target.checked)}
                      />
                      <span>底色</span>
                    </label>
                    <button type="button" className="ed-btn" onClick={() => setTextDraft(null)}>取消</button>
                    <button type="button" className="ed-btn primary" onClick={commitTextDraft}>確定</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <aside className="ed-side" aria-label="簡報美化">
          <h2>簡報外框美化</h2>
          <div className="ed-presets" role="radiogroup" aria-label="美化風格">
            {BEAUTIFY_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={beautify.preset === p.id}
                className={`ed-preset ${beautify.preset === p.id ? "on" : ""}`}
                title={p.desc}
                onClick={() => updateBeautify({ ...p.config })}
              >
                {p.label}
              </button>
            ))}
          </div>
          <p className="ed-side-desc">{activePresetDesc}</p>

          <hr className="card-sep" />

          <label className="ed-slider">
            <span>外距留白 <b>{beautify.padding} px</b></span>
            <input
              type="range" min={0} max={64} step={4} value={beautify.padding}
              onChange={(e) => patchBeautify({ padding: Number(e.target.value) })}
            />
          </label>
          <label className="ed-slider">
            <span>圖片圓角 <b>{beautify.radius} px</b></span>
            <input
              type="range" min={0} max={32} step={2} value={beautify.radius}
              onChange={(e) => patchBeautify({ radius: Number(e.target.value) })}
            />
          </label>
          <label className="ed-slider">
            <span>柔和陰影 <b>{beautify.shadow}</b></span>
            <input
              type="range" min={0} max={40} step={2} value={beautify.shadow}
              onChange={(e) => patchBeautify({ shadow: Number(e.target.value) })}
            />
          </label>

          <div className="ed-bg-block">
            <span className="ed-bg-label">背景底色</span>
            <div className="ed-bg-grid" role="radiogroup" aria-label="背景底色">
              {BG_STYLES.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  role="radio"
                  aria-checked={beautify.bg === b.id}
                  className={`ed-bg-chip ${beautify.bg === b.id ? "on" : ""} ${b.id === "transparent" ? "is-alpha" : ""}`}
                  style={b.id === "transparent" ? undefined : { background: b.swatch }}
                  title={b.label}
                  aria-label={b.label}
                  onClick={() => patchBeautify({ bg: b.id as BgStyle })}
                />
              ))}
            </div>
          </div>

          <label className="switch-row ed-border-row">
            <span>
              圖片細邊框
              <small>避免白底截圖貼進白底投影片時邊緣消失</small>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={beautify.border}
              onChange={(e) => patchBeautify({ border: e.target.checked })}
            />
          </label>
        </aside>
      </div>

      <footer className="ed-foot">
        <div className="ed-meta">
          {info && <span>{info.name} · 輸出 {layout.outW} × {layout.outH}</span>}
          {annotations.length > 0 && <span className="ed-count">已標註 {annotations.length} 處</span>}
          {selectedItem && (
            <span className="ed-sel-hint">
              已選取(拖曳移動／調整大小 · Delete 刪除{selectedItem.kind === "text" ? " · 雙擊改字" : ""})
            </span>
          )}
          {status && <span className={`msg ${status.kind}`}>{status.text}</span>}
        </div>
        <div className="ed-actions">
          <button type="button" className="ed-btn" onClick={saveAs} disabled={!loadedImg || busy} title="另存圖片 (Ctrl+S)">另存圖片…</button>
          <button type="button" className="ed-btn" onClick={saveToShots} disabled={!loadedImg || busy}>存到截圖資料夾</button>
          <button type="button" className="ed-btn primary" onClick={copyImage} disabled={!loadedImg || busy} title="複製圖片 (Ctrl+C)">複製圖片</button>
        </div>
      </footer>
    </div>
  );
}
