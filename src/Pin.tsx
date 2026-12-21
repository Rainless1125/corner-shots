import { useCallback, useEffect, useRef, useState } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ContextMenu, type MenuItem } from "./ContextMenu";
import { loadTheme, resolveDark } from "./lib/theme";
import {
  PIN_OPACITY_PRESETS,
  clampPinOpacity,
  clampPinZoom,
  formatOpacityPct,
  formatZoomPct,
  stepPinOpacity,
  stepPinZoom,
} from "./lib/pinWindow";

export interface PinImageInfo {
  id: number;
  name: string;
  width: number;
  height: number;
  baseWidth: number;
  baseHeight: number;
  initialZoom: number;
}

interface PinResizeResult {
  width: number;
  height: number;
  zoom: number;
}

const DRAG_THRESHOLD_PX = 3;

function CopyIcon() {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
      <rect x="5.2" y="5.2" width="8.3" height="8.3" rx="1.4" fill="none" stroke="currentColor" strokeWidth="1.35" />
      <path d="M10.8 5.2V3.9a1.4 1.4 0 0 0-1.4-1.4H3.9a1.4 1.4 0 0 0-1.4 1.4v5.5a1.4 1.4 0 0 0 1.4 1.4h1.3" fill="none" stroke="currentColor" strokeWidth="1.35" />
    </svg>
  );
}

function PencilIcon() {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
      <path d="M11.3 2.4a1.4 1.4 0 0 1 2 2l-7.5 7.5-2.6.6.6-2.6z" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" />
    </svg>
  );
}

function parsePinId(): number | null {
  const raw = new URLSearchParams(window.location.search).get("id");
  if (!raw) return null;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export default function Pin() {
  const [pinId] = useState<number | null>(parsePinId);
  const [info, setInfo] = useState<PinImageInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [opacity, setOpacity] = useState(1);
  const [hud, setHud] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(1);
  const opacityRef = useRef(1);
  const hudTimer = useRef<number>();
  const resizingRef = useRef(false);
  const queuedZoomRef = useRef<number | null>(null);
  const menuOpenRef = useRef(false);
  menuOpenRef.current = menu !== null;

  const flashHud = useCallback((text: string) => {
    setHud(text);
    clearTimeout(hudTimer.current);
    hudTimer.current = window.setTimeout(() => setHud(null), 950);
  }, []);

  useEffect(() => () => clearTimeout(hudTimer.current), []);

  // 同步深淺主題（供右鍵選單與錯誤提示文字配色）
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = (mode = loadTheme()) => {
      document.documentElement.dataset.theme = resolveDark(mode) ? "dark" : "light";
    };
    apply();
    const onMq = () => apply();
    mq.addEventListener("change", onMq);
    let unlisten: (() => void) | undefined;
    listen("theme-changed", () => apply()).then((u) => { unlisten = u; }).catch(() => {});
    return () => {
      mq.removeEventListener("change", onMq);
      unlisten?.();
    };
  }, []);

  // 載入此釘選浮窗的圖片資訊
  useEffect(() => {
    if (pinId === null) {
      setLoadError("無效的釘選圖片編號");
      return;
    }
    let cancelled = false;
    invoke<PinImageInfo | null>("get_pin_image", { id: pinId })
      .then((res) => {
        if (cancelled) return;
        if (!res) {
          setLoadError("找不到這張釘選圖片");
          return;
        }
        setInfo(res);
        const initial = clampPinZoom(res.initialZoom || 1);
        zoomRef.current = initial;
        setZoom(initial);
      })
      .catch((e) => {
        if (!cancelled) setLoadError(String(e));
      });
    return () => { cancelled = true; };
  }, [pinId]);

  const applyZoom = useCallback(async (targetZoom: number) => {
    if (pinId === null) return;
    const clamped = clampPinZoom(targetZoom);
    // 連續快速滾輪時合併佇列，避免同時堆疊多次視窗調整 IPC
    if (resizingRef.current) {
      queuedZoomRef.current = clamped;
      return;
    }
    resizingRef.current = true;
    try {
      const res = await invoke<PinResizeResult>("resize_pin_window", { id: pinId, zoom: clamped });
      const applied = clampPinZoom(res?.zoom ?? clamped);
      zoomRef.current = applied;
      setZoom(applied);
      flashHud(formatZoomPct(applied));
    } catch {
      // 視窗關閉途中忽略
    } finally {
      resizingRef.current = false;
      const pending = queuedZoomRef.current;
      if (pending !== null) {
        queuedZoomRef.current = null;
        if (Math.abs(pending - zoomRef.current) > 0.005) {
          void applyZoom(pending);
        }
      }
    }
  }, [pinId, flashHud]);

  const applyOpacity = useCallback((nextOpacity: number) => {
    const clamped = clampPinOpacity(nextOpacity);
    opacityRef.current = clamped;
    setOpacity(clamped);
    flashHud(`透明度 ${formatOpacityPct(clamped)}`);
  }, [flashHud]);

  const closeSelf = useCallback(() => {
    if (pinId === null) return;
    invoke("close_pin_window", { id: pinId }).catch(() => {});
  }, [pinId]);

  const closeAll = useCallback(() => {
    invoke("close_all_pin_windows").catch(() => {});
  }, []);

  const copyImage = useCallback(async () => {
    if (pinId === null) return;
    try {
      await invoke("copy_pin_image", { id: pinId });
      flashHud("已複製圖片");
    } catch (e) {
      flashHud(String(e));
    }
  }, [pinId, flashHud]);

  const openInEditor = useCallback(async () => {
    if (pinId === null) return;
    try {
      await invoke("open_pin_in_editor", { id: pinId });
    } catch (e) {
      flashHud(String(e));
    }
  }, [pinId, flashHud]);

  // 以 non-passive wheel 監聽器處理縮放與 Ctrl+滾輪調透明度，避免瀏覽器捲動或頁面縮放干擾
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (menuOpenRef.current) return;
      if (e.deltaY === 0) return;
      e.preventDefault();
      const dir: 1 | -1 = e.deltaY < 0 ? 1 : -1;
      if (e.ctrlKey || e.metaKey) {
        applyOpacity(stepPinOpacity(opacityRef.current, dir));
      } else {
        void applyZoom(stepPinZoom(zoomRef.current, dir));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [applyOpacity, applyZoom]);

  // 鍵盤操作：Esc 關閉、Ctrl+C 複製、0 還原 100%、+/- 縮放
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // 右鍵選單開著時交由 ContextMenu 自己關閉選單，不連帶關掉浮窗
        if (e.defaultPrevented || menuOpenRef.current) return;
        e.preventDefault();
        closeSelf();
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.altKey && e.key.toLowerCase() === "c") {
        e.preventDefault();
        void copyImage();
        return;
      }
      if (!mod && !e.altKey) {
        if (e.key === "0") {
          e.preventDefault();
          void applyZoom(1);
        } else if (e.key === "+" || e.key === "=") {
          e.preventDefault();
          void applyZoom(stepPinZoom(zoomRef.current, 1));
        } else if (e.key === "-" || e.key === "_") {
          e.preventDefault();
          void applyZoom(stepPinZoom(zoomRef.current, -1));
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeSelf, copyImage, applyZoom]);

  // 左鍵移動超過 3px 才啟動原生拖曳，確保單擊聚焦與雙擊關閉都不會被原生拖曳吞掉
  const dragCleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => () => dragCleanupRef.current?.(), []);

  const onMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.detail >= 2 || menuOpenRef.current) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest(".pin-bar, .ctx-menu, button")) return;

    dragCleanupRef.current?.();
    const startX = e.clientX;
    const startY = e.clientY;
    const cleanup = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", cleanup);
      dragCleanupRef.current = null;
    };
    const onMove = (ev: MouseEvent) => {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD_PX) return;
      cleanup();
      invoke("pin_start_drag").catch(() => {});
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", cleanup);
    dragCleanupRef.current = cleanup;
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest(".pin-bar, .ctx-menu, button")) return;
    e.preventDefault();
    closeSelf();
  };

  const onContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY });
  };

  const opacityPct = Math.round(opacity * 100);
  const menuItems: MenuItem[] = [
    { label: "複製圖片", hint: "Ctrl+C", onSelect: () => { void copyImage(); } },
    { label: "標註與美化…", onSelect: () => { void openInEditor(); } },
    { label: "還原 100% 大小", hint: "0", separatorBefore: true, onSelect: () => { void applyZoom(1); } },
    ...PIN_OPACITY_PRESETS.map((preset) => {
      const pct = Math.round(preset * 100);
      return {
        label: `透明度 ${pct}%`,
        hint: opacityPct === pct ? "目前" : undefined,
        onSelect: () => applyOpacity(preset),
      };
    }),
    { label: "關閉浮窗", hint: "雙擊 / Esc", separatorBefore: true, onSelect: closeSelf },
    { label: "關閉全部釘選浮窗", onSelect: closeAll },
  ];

  const imgSrc = pinId !== null ? convertFileSrc(`pin-${pinId}`, "thumb") : "";

  return (
    <div
      ref={rootRef}
      className={`pin-win ${menu ? "has-menu" : ""}`}
      onMouseDown={onMouseDown}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
    >
      <div className="pin-frame" style={{ opacity }}>
        {loadError ? (
          <div className="pin-error">{loadError}</div>
        ) : info ? (
          <img
            className="pin-img"
            src={imgSrc}
            alt={info.name}
            draggable={false}
            onError={() => setLoadError("無法載入釘選圖片")}
          />
        ) : null}
      </div>

      {info && !loadError && (
        <div className="pin-bar" role="toolbar" aria-label="釘選浮窗操作">
          <button
            type="button"
            className="pin-bar-zoom"
            title="點擊還原 100% 大小 (0) · 滾輪縮放 · Ctrl+滾輪調透明度"
            onClick={() => { void applyZoom(1); }}
          >
            {formatZoomPct(zoom)}
          </button>
          <button
            type="button"
            className="pin-bar-btn"
            title="複製圖片 (Ctrl+C)"
            aria-label="複製圖片"
            onClick={() => { void copyImage(); }}
          >
            <CopyIcon />
          </button>
          <button
            type="button"
            className="pin-bar-btn"
            title="標註與美化…"
            aria-label="標註與美化"
            onClick={() => { void openInEditor(); }}
          >
            <PencilIcon />
          </button>
          <button
            type="button"
            className="pin-bar-btn close"
            title="關閉浮窗 (雙擊 / Esc)"
            aria-label="關閉浮窗"
            onClick={closeSelf}
          >
            ×
          </button>
        </div>
      )}

      <div className={`pin-hud ${hud ? "is-open" : ""}`} role="status" aria-live="polite">
        {hud}
      </div>

      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems} onClose={() => setMenu(null)} />}
    </div>
  );
}
