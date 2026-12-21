import { useEffect, useLayoutEffect, useRef, useState } from "react";

export interface MenuItem {
  label: string;
  /** 右側的灰色提示(例如對應的快速操作) */
  hint?: string;
  /** 危險操作:需要再按一次確認,第一次按下後顯示這段文字 */
  confirm?: string;
  separatorBefore?: boolean;
  onSelect: () => void;
}

interface Props {
  x: number;
  y: number;
  items: MenuItem[];
  onClose: () => void;
}

/** 自訂右鍵選單:在彈出視窗內繪製,會自動避開視窗邊緣 */
export function ContextMenu({ x, y, items, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [armed, setArmed] = useState<number | null>(null); // 正在等待確認的項目

  // 量測選單大小後,靠右或靠下時改往左或往上展開
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const pad = 8;
    setPos({
      left: x + width + pad > window.innerWidth ? Math.max(pad, x - width) : x,
      top: y + height + pad > window.innerHeight ? Math.max(pad, y - height) : y,
    });
  }, [x, y]);

  // 點選單外面、捲動、視窗失焦或按 Esc 都關閉
  useEffect(() => {
    const outside = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("mousedown", outside, true);
    document.addEventListener("scroll", onClose, true);
    document.addEventListener("keydown", key);
    window.addEventListener("blur", onClose);
    return () => {
      document.removeEventListener("mousedown", outside, true);
      document.removeEventListener("scroll", onClose, true);
      document.removeEventListener("keydown", key);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);

  return (
    <div ref={ref} className="ctx-menu" role="menu" style={{ left: pos.left, top: pos.top }} onContextMenu={(e) => e.preventDefault()}>
      {items.map((it, i) => (
        <div key={it.label}>
          {it.separatorBefore && <div className="ctx-sep" role="separator" />}
          <button
            role="menuitem"
            className={`ctx-item ${it.confirm ? "danger" : ""} ${armed === i ? "armed" : ""}`}
            onClick={() => {
              if (it.confirm && armed !== i) return setArmed(i);
              onClose();
              it.onSelect();
            }}
          >
            <span>{armed === i && it.confirm ? it.confirm : it.label}</span>
            {it.hint && armed !== i && <span className="ctx-hint">{it.hint}</span>}
          </button>
        </div>
      ))}
    </div>
  );
}
