import { useEffect, useRef, useState } from "react";

/** 滑鼠按下後移動超過此距離才算拖曳(避免一般點擊誤觸) */
const THRESHOLD = 6;

interface Snapshot {
  id: number;
  ids: number[];
  heights: number[];
  gap: number;
  top0: number;
  startY: number;
  active: boolean;
}

/**
 * 用滑鼠事件實作的清單拖曳排序。
 * Tauri 為了支援「從檔案總管拖檔案進來」會攔截 HTML5 拖放,所以不能用 draggable。
 *
 * 用法:清單容器加上 `listRef`,每一列展開 `rowProps(id)`;點擊處理開頭先檢查 `wasDragged()`。
 */
export function useDragSort<T extends { id: number }>(items: T[], enabled: boolean, onCommit: (ids: number[]) => void) {
  const listRef = useRef<HTMLDivElement>(null);
  const snap = useRef<Snapshot | null>(null);
  const dragged = useRef(false);
  const lastOrder = useRef<number[] | null>(null);
  const [order, setOrder] = useState<number[] | null>(null);
  const [drag, setDrag] = useState<{ id: number; offset: number } | null>(null);

  const finish = () => {
    snap.current = null;
    lastOrder.current = null;
    setOrder(null);
    setDrag(null);
  };

  useEffect(() => finish, []);

  const onMouseMove = (e: MouseEvent) => {
    const s = snap.current;
    if (!s) return;
    const dy = e.clientY - s.startY;
    if (!s.active) {
      if (Math.abs(dy) < THRESHOLD) return;
      s.active = true;
      dragged.current = true;
    }
    const from = s.ids.indexOf(s.id);
    // 被拖的那一列目前的中心位置
    const origTop = s.top0 + s.heights.slice(0, from).reduce((a, h) => a + h + s.gap, 0);
    const center = origTop + dy + s.heights[from] / 2;
    // 依拖曳開始時各列的原始位置判斷:被拖列的中心越過哪些列的中線,就排在它們後面
    const others = s.ids.filter((id) => id !== s.id);
    let index = 0;
    let y = s.top0;
    s.ids.forEach((id, i) => {
      const h = s.heights[i];
      if (id !== s.id && y + h / 2 < center) index++;
      y += h + s.gap;
    });
    const next = [...others.slice(0, index), s.id, ...others.slice(index)];
    // 被拖列在新順序中的位置,用來算出它跟著游標的視覺位移
    const slotTop = s.top0 + next.slice(0, index).reduce((a, id) => a + s.heights[s.ids.indexOf(id)] + s.gap, 0);
    lastOrder.current = next;
    setOrder(next);
    setDrag({ id: s.id, offset: origTop + dy - slotTop });
  };

  const onMouseUp = () => {
    window.removeEventListener("mousemove", onMouseMove);
    window.removeEventListener("mouseup", onMouseUp);
    const s = snap.current;
    if (s?.active) {
      const o = lastOrder.current;
      if (o && o.join() !== s.ids.join()) onCommit(o);
      // 放開後的 click 事件不算點擊
      window.setTimeout(() => { dragged.current = false; }, 0);
    }
    finish();
  };

  const onMouseDown = (id: number) => (e: React.MouseEvent) => {
    if (!enabled || e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button, input")) return; // 列上的按鈕不觸發拖曳
    const rows = Array.from(listRef.current?.querySelectorAll<HTMLElement>("[data-sort-id]") ?? []);
    if (rows.length < 2) return;
    const rects = rows.map((r) => r.getBoundingClientRect());
    snap.current = {
      id,
      ids: rows.map((r) => Number(r.dataset.sortId)),
      heights: rects.map((r) => r.height),
      gap: rects.length > 1 ? rects[1].top - rects[0].bottom : 0,
      top0: rects[0].top,
      startY: e.clientY,
      active: false,
    };
    dragged.current = false;
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
  };

  const byId = new Map(items.map((it) => [it.id, it]));
  const sorted = order ? order.map((id) => byId.get(id)).filter((x): x is T => !!x) : items;

  return {
    listRef,
    sorted,
    draggingId: drag?.id ?? null,
    /** 放開滑鼠後的那一次 click 應忽略 */
    wasDragged: () => dragged.current,
    rowProps: (id: number) => ({
      "data-sort-id": id,
      onMouseDown: onMouseDown(id),
      style: drag?.id === id ? { transform: `translateY(${drag.offset}px)`, zIndex: 5, position: "relative" as const } : undefined,
    }),
  };
}
