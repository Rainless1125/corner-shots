import { useCallback, useEffect, useState } from "react";
import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

interface ShotItem { id: string; path: string; name: string; modifiedMs: number }
interface ListResult { folder: string; exists: boolean; items: ShotItem[] }

/** 縮圖由 Rust 的 thumb 協定提供(縮小版 JPEG,不載入原圖) */
const thumbSrc = (id: string) => convertFileSrc(id, "thumb");

function Thumb({ item }: { item: ShotItem }) {
  const [attempt, setAttempt] = useState(0);
  return (
    <figure className="thumb" title={item.name}>
      <img
        // 檔案可能還在寫入,失敗時重試一次
        key={attempt}
        src={thumbSrc(item.id)}
        alt={item.name}
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => attempt < 1 && setTimeout(() => setAttempt(attempt + 1), 800)}
      />
    </figure>
  );
}

export default function App() {
  const [shown, setShown] = useState(false);
  // 視窗隱藏後清掉清單,釋放縮圖;下次彈出再載入
  const [data, setData] = useState<ListResult | null>(null);

  const reload = useCallback(() => {
    invoke<ListResult>("list_screenshots").then(setData).catch(() => setData(null));
  }, []);

  useEffect(() => {
    let hideTimer: number | undefined;
    const subs = [
      listen("popup-shown", () => {
        clearTimeout(hideTimer);
        reload();
        setShown(true);
      }),
      listen("popup-hiding", () => {
        setShown(false);
        hideTimer = window.setTimeout(() => setData(null), 300);
      }),
      listen("screenshots-changed", () => setShown((s) => { if (s) reload(); return s; })),
    ];
    return () => { clearTimeout(hideTimer); subs.forEach((s) => s.then((f) => f())); };
  }, [reload]);

  return (
    <main className={`panel ${shown ? "is-shown" : ""}`}>
      <header><h1>截圖</h1>{data?.exists && <span>{data.items.length} 張</span>}</header>
      {data && !data.exists && <p className="hint">找不到資料夾<br /><code>{data.folder}</code></p>}
      {data?.exists && data.items.length === 0 && <p className="hint">資料夾內還沒有圖片</p>}
      <div className="grid">
        {data?.items.map((it) => <Thumb key={it.id} item={it} />)}
      </div>
    </main>
  );
}
