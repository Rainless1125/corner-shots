import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { loadTheme, resolveDark } from "./lib/theme";
import {
  BEAUTIFY_PRESETS,
  BG_STYLES,
  CROP_RATIOS,
  DEFAULT_BEAUTIFY,
  EDITOR_COLORS,
  MIN_CROP_SIZE,
  clampCropBox,
  computeFrameLayout,
  fitCropToRatio,
  hasStampBadge,
  hasTextBg,
  hitTestAnnotation,
  hitTestCropCorner,
  hitTestHandle,
  isFullCrop,
  isMeaningfulAnnotation,
  nextStepNumber,
  normalizeBox,
  normalizeCropDrag,
  renderComposition,
  resizeAnnotation,
  resizeCropBox,
  snapLinePoint,
  snapRectEnd,
  stampSizePx,
  translateAnnotation,
  translateCropBox,
  type Annotation,
  type BeautifyConfig,
  type BgStyle,
  type Box,
  type CropCorner,
  type CropRatioId,
  type HandleId,
  type StrokeSize,
  type ToolId,
} from "./lib/editorEngine";
import {
  QUICK_STAMP_IDS,
  STAMP_CATEGORIES,
  STAMP_ICONS,
  getStampIcon,
  isStampIconId,
  type StampIconId,
} from "./lib/stampIcons";

interface EditorImageInfo {
  rev: number;
  name: string;
  width: number;
  height: number;
}

interface EditorPalette {
  id: number;
  name: string;
  colors: { hex: string; name: string; r: number; g: number; b: number }[];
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

interface EditorSnapshot {
  annotations: Annotation[];
  crop: Box | null;
}

interface HistoryState {
  past: EditorSnapshot[];
  present: EditorSnapshot;
  future: EditorSnapshot[];
}

type TransformOp =
  | { kind: "move"; index: number; startX: number; startY: number; origin: Annotation; before: EditorSnapshot; changed: boolean }
  | { kind: "resize"; index: number; handle: HandleId; origin: Annotation; before: EditorSnapshot; changed: boolean };

type CropOp =
  | { kind: "resize"; corner: CropCorner; origin: Box }
  | { kind: "move"; startX: number; startY: number; origin: Box }
  | { kind: "draw"; startX: number; startY: number };

const MAX_HISTORY = 60;
const EMPTY_SNAPSHOT: EditorSnapshot = { annotations: [], crop: null };
const EMPTY_HISTORY: HistoryState = { past: [], present: EMPTY_SNAPSHOT, future: [] };
const BEAUTIFY_KEY = "corner-shots.editor.beautify";
const TEXT_BG_KEY = "corner-shots.editor.textBg";
const STAMP_ICON_KEY = "corner-shots.editor.stampIcon";
const STAMP_BADGE_KEY = "corner-shots.editor.stampBadge";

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

function loadStampIcon(): StampIconId {
  try {
    const v = localStorage.getItem(STAMP_ICON_KEY);
    if (v && isStampIconId(v)) return v;
  } catch { /* ignore */ }
  return "check";
}

function saveStampIcon(id: StampIconId) {
  try { localStorage.setItem(STAMP_ICON_KEY, id); } catch { /* ignore */ }
}

function loadStampBadge(): boolean {
  try {
    return localStorage.getItem(STAMP_BADGE_KEY) === "1";
  } catch {
    return false;
  }
}

function saveStampBadge(on: boolean) {
  try { localStorage.setItem(STAMP_BADGE_KEY, on ? "1" : "0"); } catch { /* ignore */ }
}

function closestStrokeSize(px: number, scale: number): StrokeSize {
  const candidates: StrokeSize[] = ["sm", "md", "lg"];
  let best: StrokeSize = "md";
  let bestDiff = Infinity;
  for (const s of candidates) {
    const d = Math.abs(stampSizePx(s, scale) - px);
    if (d < bestDiff) {
      bestDiff = d;
      best = s;
    }
  }
  return best;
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

function sameBox(a: Box | null, b: Box | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

const TOOLS: { id: ToolId; label: string; key: string; hint: string }[] = [
  { id: "select", label: "選取", key: "V", hint: "選取並拖曳移動、縮放、改色或刪除單一標註；畫布右鍵或 Esc 可隨時快速切回" },
  { id: "rect", label: "框選", key: "1", hint: "畫重點方框 (按住 Shift 畫正方形)" },
  { id: "arrow", label: "箭頭", key: "2", hint: "畫指向箭頭 (按住 Shift 鎖定 45°)" },
  { id: "mosaic", label: "馬賽克", key: "3", hint: "框選遮蔽敏感資訊" },
  { id: "step", label: "編號", key: "4", hint: "點擊依序加上 ① ② ③ 步驟標記" },
  { id: "highlight", label: "螢光", key: "5", hint: "半透明螢光標記文字或欄位" },
  { id: "text", label: "文字", key: "6", hint: "點擊畫面加上文字標籤 (可切換底色／純字)" },
  { id: "spotlight", label: "聚光", key: "7", hint: "框選聚焦區域，自動壓暗周圍突顯重點 (可畫多區)" },
  { id: "stamp", label: "圖示", key: "8", hint: "點擊插入 32 種常用辦公與簡報圖示 (支援選色與純圖示／圓底徽章)" },
  { id: "crop", label: "裁切", key: "C", hint: "非破壞性裁切圖片，支援自由或 16:9 / 4:3 / 1:1 比例" },
];

const SIZES: { id: StrokeSize; label: string }[] = [
  { id: "sm", label: "細" },
  { id: "md", label: "中" },
  { id: "lg", label: "粗" },
];

function StampIconSvg({ id, size = 16 }: { id: StampIconId; size?: number }) {
  const def = getStampIcon(id);
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      {def.fills?.map((d, i) => <path key={`f${i}`} d={d} fill="currentColor" />)}
      {def.strokes?.map((d, i) => (
        <path key={`s${i}`} d={d} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
      ))}
      {def.dots?.map(([cx, cy, r], i) => <circle key={`d${i}`} cx={cx} cy={cy} r={r} fill="currentColor" />)}
    </svg>
  );
}

function ToolIcon({ id, stampIcon }: { id: ToolId; stampIcon?: StampIconId }) {
  const p = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (id) {
    case "select":
      return (
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path d="M3.5 2.5L12.5 8l-4 .9-1.7 4.1z" fill="currentColor" stroke="currentColor" strokeWidth="1" strokeLinejoin="round" />
        </svg>
      );
    case "rect":
      return <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="2.5" y="3.5" width="11" height="9" rx="1.6" {...p} /></svg>;
    case "arrow":
      return <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3 13L12.5 3.5M7 3.5h5.5V9" {...p} /></svg>;
    case "mosaic":
      return (
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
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
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <circle cx="8" cy="8" r="5.8" {...p} />
          <path d="M8 5.2v5.6M6.8 6.4L8 5.2" {...p} />
        </svg>
      );
    case "highlight":
      return (
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <rect x="2" y="5.2" width="12" height="5.6" rx="1.8" fill="currentColor" opacity="0.38" />
          <path d="M3.5 8h9" {...p} />
        </svg>
      );
    case "spotlight":
      return (
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path d="M2 2h12v12H2zM5 5v6h6V5z" fill="currentColor" fillRule="evenodd" opacity="0.55" />
          <rect x="5" y="5" width="6" height="6" rx="1" {...p} />
        </svg>
      );
    case "text":
      return <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3.5 4h9M8 4v8.5M6 12.5h4" {...p} /></svg>;
    case "stamp":
      return <StampIconSvg id={stampIcon ?? "check"} size={14} />;
    case "crop":
      return (
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path d="M4.5 2v9.5H14M2 4.5h9.5V14" {...p} />
        </svg>
      );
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
  const [stampIcon, setStampIcon] = useState<StampIconId>(loadStampIcon);
  const [stampBadge, setStampBadge] = useState<boolean>(loadStampBadge);
  const [stampMenuOpen, setStampMenuOpen] = useState(false);
  const [beautify, setBeautify] = useState<BeautifyConfig>(loadBeautify);

  const [palettes, setPalettes] = useState<EditorPalette[]>([]);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const [history, setHistory] = useState<HistoryState>(EMPTY_HISTORY);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [draft, setDraft] = useState<Annotation | null>(null);
  const [textDraft, setTextDraft] = useState<TextDraft | null>(null);
  const [selectCursor, setSelectCursor] = useState<string>("default");

  // 裁切互動暫存狀態(進入裁切工具時啟用)
  const [cropDraft, setCropDraft] = useState<Box | null>(null);
  const [cropRatio, setCropRatio] = useState<CropRatioId>("free");
  const [cropCursor, setCropCursor] = useState<string>("crosshair");

  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const outCanvasRef = useRef<HTMLCanvasElement>(null);
  const workCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const transformRef = useRef<TransformOp | null>(null);
  const cropOpRef = useRef<CropOp | null>(null);
  const prevToolRef = useRef<ToolId>("rect");
  const textInputRef = useRef<HTMLTextAreaElement>(null);
  const paletteWrapRef = useRef<HTMLDivElement>(null);
  const stampBarRef = useRef<HTMLDivElement>(null);
  const statusTimerRef = useRef<number>();

  const annotations = history.present.annotations;
  const crop = history.present.crop;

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

  // 連動主視窗「常用色票庫」(data/palettes.json),隨時取用公司/客戶品牌色
  const reloadPalettes = useCallback(() => {
    invoke<EditorPalette[]>("list_palettes")
      .then((list) => setPalettes(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    reloadPalettes();
    const un = listen("palettes-changed", () => reloadPalettes());
    return () => { un.then((f) => f()); };
  }, [reloadPalettes]);

  // 點擊色票庫或圖示總覽浮窗外部自動收起
  useEffect(() => {
    if (!paletteOpen && !stampMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      const node = e.target as Node;
      if (paletteOpen && paletteWrapRef.current && !paletteWrapRef.current.contains(node)) {
        setPaletteOpen(false);
      }
      if (stampMenuOpen && stampBarRef.current && !stampBarRef.current.contains(node)) {
        setStampMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [paletteOpen, stampMenuOpen]);

  // 載入原圖資訊與監聽切換新圖事件
  const acceptNewImage = useCallback((next: EditorImageInfo | null) => {
    setInfo(next);
    setHistory(EMPTY_HISTORY);
    setSelectedIdx(null);
    setDraft(null);
    setTextDraft(null);
    setCropDraft(null);
    setCropRatio("free");
    setStampMenuOpen(false);
    setTool((t) => (t === "crop" ? "rect" : t));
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
  const activeCrop = useMemo(() => clampCropBox(crop, imgW, imgH), [crop, imgW, imgH]);
  const isCropping = tool === "crop" && cropDraft !== null;
  const layout = useMemo(
    () =>
      isCropping
        ? computeFrameLayout(imgW, imgH, DEFAULT_BEAUTIFY)
        : computeFrameLayout(activeCrop.w, activeCrop.h, beautify),
    [isCropping, imgW, imgH, activeCrop.w, activeCrop.h, beautify],
  );
  const nextStep = useMemo(() => nextStepNumber(annotations), [annotations]);

  const validSelected = selectedIdx !== null && selectedIdx >= 0 && selectedIdx < annotations.length ? selectedIdx : null;
  const selectedItem = validSelected !== null ? annotations[validSelected] : null;
  const isCustomColor = !EDITOR_COLORS.some((c) => c.hex.toUpperCase() === color.toUpperCase());
  const totalSavedColors = useMemo(() => palettes.reduce((sum, p) => sum + p.colors.length, 0), [palettes]);

  // 每次標註、裁切、選取狀態、拖曳草稿或簡報美化參數變動時即時重繪畫布
  useEffect(() => {
    const out = outCanvasRef.current;
    if (!out || !loadedImg) return;
    if (!workCanvasRef.current) workCanvasRef.current = document.createElement("canvas");
    renderComposition(
      out,
      workCanvasRef.current,
      loadedImg,
      imgW,
      imgH,
      annotations,
      draft,
      beautify,
      isCropping ? null : validSelected,
      crop,
      isCropping ? cropDraft : null,
    );
  }, [loadedImg, imgW, imgH, annotations, draft, beautify, validSelected, crop, isCropping, cropDraft]);

  const textOpen = textDraft !== null;
  useLayoutEffect(() => {
    if (textOpen) textInputRef.current?.focus();
  }, [textOpen]);

  // 推入一筆新的歷史快照(同時記錄標註與裁切框,供復原/重做)
  const commitSnapshot = useCallback((nextPresent: EditorSnapshot) => {
    setHistory((h) => ({
      past: [...h.past.slice(-(MAX_HISTORY - 1)), h.present],
      present: nextPresent,
      future: [],
    }));
  }, []);

  const commitAnnotations = useCallback((nextAnnotations: Annotation[]) => {
    setHistory((h) => ({
      past: [...h.past.slice(-(MAX_HISTORY - 1)), h.present],
      present: { ...h.present, annotations: nextAnnotations },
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
    if (a.kind === "stamp") {
      setStampIcon(a.icon);
      setStampBadge(hasStampBadge(a));
      setSize(closestStrokeSize(a.size, layout.scale));
    } else if ("size" in a) {
      setSize(a.size);
    }
    if (a.kind === "text") setTextBg(hasTextBg(a));
  };

  const selectTool = useCallback((next: ToolId) => {
    setPaletteOpen(false);
    setStampMenuOpen(false);
    if (next === "crop") {
      if (tool !== "crop") prevToolRef.current = tool;
      setSelectedIdx(null);
      setTextDraft(null);
      setDraft(null);
      setCropDraft(clampCropBox(crop, imgW, imgH));
      setTool("crop");
      return;
    }
    if (tool === "crop") {
      cropOpRef.current = null;
      setCropDraft(null);
    }
    setTool(next);
    if (next !== "select") setSelectedIdx(null);
    if (next === "text") setTextBg(loadTextBg());
    if (next === "stamp") {
      setStampIcon(loadStampIcon());
      setStampBadge(loadStampBadge());
    }
    if (next === "highlight") {
      setColor((c) => (c === "#18181B" || c === "#FFFFFF" ? "#FACC15" : c));
    }
  }, [tool, crop, imgW, imgH]);

  const applyCrop = useCallback(() => {
    if (!cropDraft) return;
    const clamped = clampCropBox(cropDraft, imgW, imgH);
    const nextCrop = isFullCrop(clamped, imgW, imgH) ? null : clamped;
    cropOpRef.current = null;
    setCropDraft(null);
    setTool(prevToolRef.current === "crop" ? "rect" : prevToolRef.current);
    if (!sameBox(crop, nextCrop)) {
      commitSnapshot({ annotations, crop: nextCrop });
      flashStatus("ok", nextCrop ? `已裁切為 ${nextCrop.w} × ${nextCrop.h}` : "已恢復為完整原圖");
    }
  }, [cropDraft, imgW, imgH, crop, annotations, commitSnapshot, flashStatus]);

  const cancelCrop = useCallback(() => {
    cropOpRef.current = null;
    setCropDraft(null);
    setTool(prevToolRef.current === "crop" ? "rect" : prevToolRef.current);
  }, []);

  const resetCropDraft = useCallback(() => {
    setCropRatio("free");
    setCropDraft({ x: 0, y: 0, w: imgW, h: imgH });
  }, [imgW, imgH]);

  const chooseCropRatio = (id: CropRatioId) => {
    setCropRatio(id);
    const entry = CROP_RATIOS.find((r) => r.id === id);
    if (entry?.ratio && cropDraft) {
      setCropDraft(fitCropToRatio(imgW, imgH, entry.ratio, cropDraft));
    }
  };

  const chooseColor = (hex: string) => {
    setColor(hex);
    if (validSelected !== null) {
      const cur = annotations[validSelected];
      if ("color" in cur && cur.color !== hex) {
        const next = annotations.map((a, i) => (i === validSelected ? { ...cur, color: hex } : a));
        commitAnnotations(next);
      }
    }
  };

  const chooseSize = (s: StrokeSize) => {
    setSize(s);
    if (validSelected !== null) {
      const cur = annotations[validSelected];
      if (cur.kind === "stamp") {
        const nextSize = stampSizePx(s, layout.scale);
        if (cur.size !== nextSize) {
          const half = nextSize / 2;
          const updated: Annotation = {
            ...cur,
            size: nextSize,
            x: Math.max(Math.min(half, imgW / 2), Math.min(Math.max(imgW - half, imgW / 2), cur.x)),
            y: Math.max(Math.min(half, imgH / 2), Math.min(Math.max(imgH - half, imgH / 2), cur.y)),
          };
          commitAnnotations(annotations.map((a, i) => (i === validSelected ? updated : a)));
        }
      } else if ("size" in cur && cur.size !== s) {
        const next = annotations.map((a, i) => (i === validSelected ? { ...cur, size: s } : a));
        commitAnnotations(next);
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
        commitAnnotations(next);
      }
    }
  };

  const chooseStampIcon = (icon: StampIconId) => {
    setStampIcon(icon);
    saveStampIcon(icon);
    setStampMenuOpen(false);
    if (validSelected !== null) {
      const cur = annotations[validSelected];
      if (cur.kind === "stamp" && cur.icon !== icon) {
        commitAnnotations(annotations.map((a, i) => (i === validSelected ? { ...cur, icon } : a)));
      }
    }
  };

  const chooseStampBadge = (badge: boolean) => {
    setStampBadge(badge);
    saveStampBadge(badge);
    if (validSelected !== null) {
      const cur = annotations[validSelected];
      if (cur.kind === "stamp" && hasStampBadge(cur) !== badge) {
        commitAnnotations(annotations.map((a, i) => (i === validSelected ? { ...cur, badge } : a)));
      }
    }
  };

  const commitAnnotation = useCallback((a: Annotation) => {
    if (!isMeaningfulAnnotation(a, layout.scale)) return;
    setHistory((h) => ({
      past: [...h.past.slice(-(MAX_HISTORY - 1)), h.present],
      present: { ...h.present, annotations: [...h.present.annotations, a] },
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
        commitAnnotations(next);
        setSelectedIdx(null);
        return next;
      }
      if (trimmed === cur.text && hasTextBg(cur) === textBg) return annotations;
      const next = annotations.map((a, i) => (i === editIdx ? { ...cur, text: trimmed, bg: textBg } : a));
      commitAnnotations(next);
      return next;
    }
    if (!trimmed) return annotations;
    const item: Annotation = { kind: "text", x: textDraft.imgX, y: textDraft.imgY, text: trimmed, color, size, bg: textBg };
    const next = [...annotations, item];
    commitAnnotations(next);
    return next;
  }, [textDraft, annotations, color, size, textBg, commitAnnotations]);

  const deleteSelected = useCallback(() => {
    if (validSelected === null) return;
    const next = annotations.filter((_, i) => i !== validSelected);
    commitAnnotations(next);
    setSelectedIdx(null);
  }, [validSelected, annotations, commitAnnotations]);

  const undo = useCallback(() => {
    setTextDraft(null);
    if (tool === "crop") {
      cropOpRef.current = null;
      setCropDraft(null);
      setTool(prevToolRef.current === "crop" ? "rect" : prevToolRef.current);
    }
    setHistory((h) => {
      if (h.past.length === 0) return h;
      const prev = h.past[h.past.length - 1];
      setSelectedIdx((idx) => (idx !== null && idx < prev.annotations.length ? idx : null));
      return {
        past: h.past.slice(0, -1),
        present: prev,
        future: [h.present, ...h.future.slice(0, MAX_HISTORY - 1)],
      };
    });
  }, [tool]);

  const redo = useCallback(() => {
    setTextDraft(null);
    setHistory((h) => {
      if (h.future.length === 0) return h;
      const next = h.future[0];
      setSelectedIdx((idx) => (idx !== null && idx < next.annotations.length ? idx : null));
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
    if (annotations.length > 0 || crop !== null) commitSnapshot(EMPTY_SNAPSHOT);
  };

  const measureCtx = () => workCanvasRef.current?.getContext("2d") ?? null;

  // 將滑鼠座標換算回原圖像素座標(自動扣除簡報留白、裁切偏移與 CSS 縮放)
  const pointerToImage = (e: React.PointerEvent<HTMLCanvasElement> | React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = outCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const outX = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * canvas.width;
    const outY = ((e.clientY - rect.top) / Math.max(rect.height, 1)) * canvas.height;
    const leftPct = Math.max(4, Math.min(82, ((e.clientX - rect.left) / Math.max(rect.width, 1)) * 100));
    const topPct = Math.max(4, Math.min(84, ((e.clientY - rect.top) / Math.max(rect.height, 1)) * 100));
    if (isCropping) {
      return {
        x: Math.max(0, Math.min(imgW, outX)),
        y: Math.max(0, Math.min(imgH, outY)),
        leftPct,
        topPct,
      };
    }
    const vx = outX - layout.imgX + activeCrop.x;
    const vy = outY - layout.imgY + activeCrop.y;
    return {
      x: Math.max(activeCrop.x, Math.min(activeCrop.x + activeCrop.w, vx)),
      y: Math.max(activeCrop.y, Math.min(activeCrop.y + activeCrop.h, vy)),
      leftPct,
      topPct,
    };
  };

  const currentCropRatioNum = CROP_RATIOS.find((r) => r.id === cropRatio)?.ratio ?? null;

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
    if (tool === "rect" || tool === "mosaic" || tool === "highlight" || tool === "spotlight") {
      const end = tool === "rect" || tool === "spotlight" ? snapRectEnd(x1, y1, x2, y2, shift) : { x: x2, y: y2 };
      const box = normalizeBox(x1, y1, end.x, end.y, imgW, imgH);
      if (tool === "rect") return { kind: "rect", ...box, color, size };
      if (tool === "mosaic") return { kind: "mosaic", ...box, size };
      if (tool === "spotlight") return { kind: "spotlight", ...box };
      return { kind: "highlight", ...box, color };
    }
    return null;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!loadedImg) return;

    // 畫布右鍵:單手快速切回選取模式;若正好點在標註上則直接選中它方便移動／刪除
    if (e.button === 2) {
      if (isCropping) return;
      e.preventDefault();
      setPaletteOpen(false);
      setStampMenuOpen(false);
      dragStartRef.current = null;
      transformRef.current = null;
      setDraft(null);
      const list = textDraft ? commitTextDraft() : annotations;
      const pt = pointerToImage(e);
      const hit = hitTestAnnotation(list, pt.x, pt.y, layout.scale, measureCtx());
      setTool("select");
      if (hit !== null) {
        setSelectedIdx(hit);
        syncToolbarTo(list[hit]);
      } else {
        setSelectedIdx(null);
      }
      return;
    }

    if (e.button !== 0) return;
    setPaletteOpen(false);
    setStampMenuOpen(false);
    if (textDraft) commitTextDraft();
    const pt = pointerToImage(e);

    if (isCropping && cropDraft) {
      e.currentTarget.setPointerCapture(e.pointerId);
      const corner = hitTestCropCorner(cropDraft, pt.x, pt.y, layout.scale);
      if (corner) {
        cropOpRef.current = { kind: "resize", corner, origin: cropDraft };
        return;
      }
      const inside =
        !isFullCrop(cropDraft, imgW, imgH) &&
        pt.x >= cropDraft.x && pt.x <= cropDraft.x + cropDraft.w &&
        pt.y >= cropDraft.y && pt.y <= cropDraft.y + cropDraft.h;
      if (inside) {
        cropOpRef.current = { kind: "move", startX: pt.x, startY: pt.y, origin: cropDraft };
        return;
      }
      cropOpRef.current = { kind: "draw", startX: pt.x, startY: pt.y };
      return;
    }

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
            before: history.present,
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
          before: history.present,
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
    if (tool === "stamp") {
      const stampPx = stampSizePx(size, layout.scale);
      const half = stampPx / 2;
      const sx = Math.max(Math.min(half, imgW / 2), Math.min(Math.max(imgW - half, imgW / 2), pt.x));
      const sy = Math.max(Math.min(half, imgH / 2), Math.min(Math.max(imgH - half, imgH / 2), pt.y));
      commitAnnotation({ kind: "stamp", icon: stampIcon, x: sx, y: sy, size: stampPx, color, badge: stampBadge });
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

    // 裁切模式互動
    if (isCropping && cropDraft) {
      const cop = cropOpRef.current;
      if (cop) {
        if (cop.kind === "resize") {
          setCropDraft(resizeCropBox(cop.origin, cop.corner, pt.x, pt.y, imgW, imgH, currentCropRatioNum));
        } else if (cop.kind === "move") {
          setCropDraft(translateCropBox(cop.origin, pt.x - cop.startX, pt.y - cop.startY, imgW, imgH));
        } else {
          const next = normalizeCropDrag(cop.startX, cop.startY, pt.x, pt.y, imgW, imgH, currentCropRatioNum);
          if (next.w >= MIN_CROP_SIZE && next.h >= MIN_CROP_SIZE) setCropDraft(next);
        }
        return;
      }
      const corner = hitTestCropCorner(cropDraft, pt.x, pt.y, layout.scale);
      if (corner) {
        setCropCursor(cursorForHandle(corner));
        return;
      }
      const inside =
        !isFullCrop(cropDraft, imgW, imgH) &&
        pt.x >= cropDraft.x && pt.x <= cropDraft.x + cropDraft.w &&
        pt.y >= cropDraft.y && pt.y <= cropDraft.y + cropDraft.h;
      setCropCursor(inside ? "move" : "crosshair");
      return;
    }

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
        present: {
          ...op.before,
          annotations: op.before.annotations.map((item, i) => (i === op.index ? updated : item)),
        },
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
    if (cropOpRef.current) {
      cropOpRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      return;
    }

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
    if (final && isMeaningfulAnnotation(final, layout.scale)) {
      commitAnnotation(final);
      return;
    }
    // 拖曳型工具下「只點一下沒拖曳」且剛好命中既有標註 → 順手切回選取並選中它
    const hit = hitTestAnnotation(annotations, pt.x, pt.y, layout.scale, measureCtx());
    if (hit !== null) {
      setTool("select");
      setSelectedIdx(hit);
      syncToolbarTo(annotations[hit]);
    }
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
    const exportCrop =
      isCropping && cropDraft
        ? (isFullCrop(cropDraft, imgW, imgH) ? null : clampCropBox(cropDraft, imgW, imgH))
        : crop;
    if (!workCanvasRef.current) workCanvasRef.current = document.createElement("canvas");
    // 匯出時 selectedIndex 與 cropOverlay 一律傳 null,避免把輔助線印進成品
    renderComposition(out, workCanvasRef.current, loadedImg, imgW, imgH, finalList, null, beautify, null, exportCrop, null);
    const url = out.toDataURL("image/png");
    // 立即把畫布預覽還原
    renderComposition(
      out,
      workCanvasRef.current,
      loadedImg,
      imgW,
      imgH,
      finalList,
      null,
      beautify,
      isCropping ? null : (validSelected !== null && validSelected < finalList.length ? validSelected : null),
      crop,
      isCropping ? cropDraft : null,
    );
    return url;
  }, [loadedImg, textDraft, commitTextDraft, annotations, isCropping, cropDraft, imgW, imgH, crop, beautify, validSelected]);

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

  const pinToScreen = useCallback(async () => {
    if (busy) return;
    const pngBase64 = exportPngBase64();
    if (!pngBase64) return;
    setBusy(true);
    try {
      await invoke<number>("pin_edited_image", { pngBase64, name: info?.name });
      flashStatus("ok", "已釘選到螢幕最上層（滾輪縮放 · Ctrl+滾輪調透明度 · 雙擊關閉）");
    } catch (e) {
      flashStatus("error", String(e));
    } finally {
      setBusy(false);
    }
  }, [busy, exportPngBase64, info?.name, flashStatus]);

  // 快捷鍵:V/1~8/C 切工具、Esc 分層退回選取、Ctrl+Z/Y 復原重做、Ctrl+C 複製、Ctrl+S 另存、Delete 刪選取、方向鍵微調、裁切 Enter/Esc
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
        if (isCropping && e.key === "Enter") { e.preventDefault(); applyCrop(); return; }
        if (isCropping && e.key === "Escape") { e.preventDefault(); cancelCrop(); return; }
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
            commitAnnotations(annotations.map((a, i) => (i === validSelected ? moved : a)));
          }
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          // 分層退回:先關浮窗 → 再取消拖曳中草稿 → 再從繪圖工具退回選取模式 → 最後取消選取
          if (paletteOpen || stampMenuOpen) {
            setPaletteOpen(false);
            setStampMenuOpen(false);
            return;
          }
          if (draft || dragStartRef.current || transformRef.current) {
            dragStartRef.current = null;
            transformRef.current = null;
            setDraft(null);
            return;
          }
          if (tool !== "select") {
            selectTool("select");
            return;
          }
          setSelectedIdx(null);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo, copyImage, saveAs, selectTool, validSelected, deleteSelected, annotations, imgW, imgH, layout.scale, commitAnnotations, isCropping, applyCrop, cancelCrop, paletteOpen, stampMenuOpen, draft, tool]);

  const activePresetDesc = BEAUTIFY_PRESETS.find((p) => p.id === beautify.preset)?.desc ?? "已自訂簡報外框參數";
  const showStampBar = (tool === "stamp" || selectedItem?.kind === "stamp") && !isCropping;
  const activeStampIcon = selectedItem?.kind === "stamp" ? selectedItem.icon : stampIcon;
  const activeStampBadge = selectedItem?.kind === "stamp" ? hasStampBadge(selectedItem) : stampBadge;
  const quickStamps: StampIconId[] = QUICK_STAMP_IDS.includes(activeStampIcon)
    ? [...QUICK_STAMP_IDS]
    : [...QUICK_STAMP_IDS, activeStampIcon];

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
              <ToolIcon id={t.id} stampIcon={activeStampIcon} />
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
              className={`ed-swatch ${color.toUpperCase() === c.hex ? "on" : ""}`}
              style={{ background: c.hex }}
              title={c.label}
              aria-label={c.label}
              aria-pressed={color.toUpperCase() === c.hex}
              onClick={() => chooseColor(c.hex)}
            />
          ))}
          <div className="ed-palette-wrap" ref={paletteWrapRef}>
            <button
              type="button"
              className={`ed-palette-btn ${isCustomColor || paletteOpen ? "on" : ""}`}
              aria-label="常用色票庫"
              aria-expanded={paletteOpen}
              title={totalSavedColors > 0 ? `從常用色票庫選色 (${totalSavedColors} 色)` : "從常用色票庫選色"}
              onClick={() => setPaletteOpen((v) => !v)}
            >
              {isCustomColor ? (
                <span className="ed-palette-dot" style={{ background: color }} aria-hidden="true" />
              ) : (
                <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                  <circle cx="5.2" cy="5.5" r="2" fill="#EF4444" />
                  <circle cx="10.8" cy="5.5" r="2" fill="#3B82F6" />
                  <circle cx="8" cy="10.8" r="2" fill="#22C55E" />
                </svg>
              )}
            </button>
            {paletteOpen && (
              <div className="ed-palette-pop" role="dialog" aria-label="常用色票庫選色">
                <div className="ed-palette-pop-head">常用色票庫</div>
                {totalSavedColors === 0 ? (
                  <p className="ed-palette-empty">尚未收藏色票，可於主視窗「工具 → 螢幕取色」建立公司或客戶品牌色。</p>
                ) : (
                  <div className="ed-palette-groups">
                    {palettes.filter((p) => p.colors.length > 0).map((p) => (
                      <div key={p.id} className="ed-palette-group">
                        <div className="ed-palette-gname">{p.name}</div>
                        <div className="ed-palette-list">
                          {p.colors.map((sw) => (
                            <button
                              key={sw.hex}
                              type="button"
                              className={`ed-palette-chip ${color.toUpperCase() === sw.hex.toUpperCase() ? "on" : ""}`}
                              title={`${sw.name ? `${sw.name} ` : ""}${sw.hex}`}
                              onClick={() => { chooseColor(sw.hex); setPaletteOpen(false); }}
                            >
                              <span className="ed-palette-chip-dot" style={{ background: sw.hex }} aria-hidden="true" />
                              <span>{sw.name || sw.hex}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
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
          <button type="button" className="ed-btn" onClick={clearAll} disabled={annotations.length === 0 && !textDraft && crop === null} title="清除全部標註與裁切">清除</button>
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
                style={tool === "select" ? { cursor: selectCursor } : isCropping ? { cursor: cropCursor } : undefined}
                onMouseDown={(e) => { if (tool === "text") e.preventDefault(); }}
                onContextMenu={(e) => e.preventDefault()}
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

          {isCropping && cropDraft && (
            <div className="ed-crop-bar" role="toolbar" aria-label="裁切選項">
              <div className="ed-group ed-sizes" role="radiogroup" aria-label="裁切比例">
                {CROP_RATIOS.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    role="radio"
                    aria-checked={cropRatio === r.id}
                    className={cropRatio === r.id ? "on" : ""}
                    onClick={() => chooseCropRatio(r.id)}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
              <span className="ed-crop-dim">{Math.round(cropDraft.w)} × {Math.round(cropDraft.h)}</span>
              <button type="button" className="ed-btn" onClick={resetCropDraft} title="恢復成完整原圖範圍">重設</button>
              <button type="button" className="ed-btn" onClick={cancelCrop} title="取消裁切 (Esc)">取消</button>
              <button type="button" className="ed-btn primary" onClick={applyCrop} title="套用裁切 (Enter)">套用裁切</button>
            </div>
          )}

          {showStampBar && (
            <div className="ed-stamp-wrap" ref={stampBarRef}>
              {stampMenuOpen && (
                <div className="ed-stamp-pop" role="dialog" aria-label="全部常用圖示">
                  <div className="ed-stamp-pop-head">
                    <span>常用辦公與簡報圖示</span>
                    <small>共 {STAMP_ICONS.length} 種 · 可搭配上方色盤與常用色票庫變色</small>
                  </div>
                  <div className="ed-stamp-cats">
                    {STAMP_CATEGORIES.map((cat) => (
                      <div key={cat.id} className="ed-stamp-cat">
                        <div className="ed-stamp-cat-name">{cat.label}</div>
                        <div className="ed-stamp-grid">
                          {STAMP_ICONS.filter((it) => it.category === cat.id).map((it) => (
                            <button
                              key={it.id}
                              type="button"
                              className={`ed-stamp-cell ${activeStampIcon === it.id ? "on" : ""}`}
                              title={it.label}
                              aria-label={it.label}
                              aria-pressed={activeStampIcon === it.id}
                              onClick={() => chooseStampIcon(it.id)}
                            >
                              <StampIconSvg id={it.id} size={18} />
                              <span>{it.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div className="ed-stamp-bar" role="toolbar" aria-label="常用圖示選項">
                <div className="ed-group" role="group" aria-label="快捷圖示">
                  {quickStamps.map((id) => {
                    const def = getStampIcon(id);
                    return (
                      <button
                        key={id}
                        type="button"
                        className={`ed-stamp-btn ${activeStampIcon === id ? "on" : ""}`}
                        title={def.label}
                        aria-label={def.label}
                        aria-pressed={activeStampIcon === id}
                        onClick={() => chooseStampIcon(id)}
                      >
                        <StampIconSvg id={id} size={16} />
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  className={`ed-btn ed-stamp-more ${stampMenuOpen ? "primary" : ""}`}
                  aria-expanded={stampMenuOpen}
                  title="展開全部 32 種辦公與簡報圖示"
                  onClick={() => setStampMenuOpen((v) => !v)}
                >
                  全部 {STAMP_ICONS.length} {stampMenuOpen ? "▾" : "▴"}
                </button>
                <div className="ed-sep" />
                <div className="ed-group ed-sizes" role="radiogroup" aria-label="圖示背景樣式">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={!activeStampBadge}
                    className={!activeStampBadge ? "on" : ""}
                    title="無底色純向量圖示（附柔和防吃色外框）"
                    onClick={() => chooseStampBadge(false)}
                  >
                    純圖示
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={activeStampBadge}
                    className={activeStampBadge ? "on" : ""}
                    title="實心圓底徽章，壓在複雜截圖上最醒目"
                    onClick={() => chooseStampBadge(true)}
                  >
                    圓底徽章
                  </button>
                </div>
              </div>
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
          {crop && <span className="ed-count">已裁切</span>}
          {annotations.length > 0 && <span className="ed-count">已標註 {annotations.length} 處</span>}
          {selectedItem ? (
            <span className="ed-sel-hint">
              已選取(拖曳移動／調整大小 · Delete 刪除{selectedItem.kind === "text" ? " · 雙擊改字" : ""})
            </span>
          ) : !status && !isCropping && tool !== "select" ? (
            <span className="ed-sel-hint">右鍵 / Esc 快速回選取</span>
          ) : null}
          {status && <span className={`msg ${status.kind}`}>{status.text}</span>}
        </div>
        <div className="ed-actions">
          <button
            type="button"
            className="ed-btn"
            onClick={pinToScreen}
            disabled={!loadedImg || busy}
            title="將目前成品釘選到螢幕最上層（滾輪縮放 · Ctrl+滾輪調透明度 · 雙擊關閉）"
          >
            釘選到螢幕
          </button>
          <button type="button" className="ed-btn" onClick={saveAs} disabled={!loadedImg || busy} title="另存圖片 (Ctrl+S)">另存圖片…</button>
          <button type="button" className="ed-btn" onClick={saveToShots} disabled={!loadedImg || busy}>存到截圖資料夾</button>
          <button type="button" className="ed-btn primary" onClick={copyImage} disabled={!loadedImg || busy} title="複製圖片 (Ctrl+C)">複製圖片</button>
        </div>
      </footer>
    </div>
  );
}
