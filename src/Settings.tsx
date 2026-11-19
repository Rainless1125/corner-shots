import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { loadTheme, resolveDark } from "./lib/theme";

type Corner = "top-left" | "top-right" | "bottom-left" | "bottom-right";
interface SettingsData {
  library: { folder: string; maxItems: number };
  hotCorner: { corner: Corner; edgePx: number; dwellMs: number };
  clipboard: { enabled: boolean; maxItems: number };
  autostart: boolean;
}

const CORNERS: { id: Corner; label: string }[] = [
  { id: "top-left", label: "左上" },
  { id: "top-right", label: "右上" },
  { id: "bottom-left", label: "左下" },
  { id: "bottom-right", label: "右下" },
];

const DEFAULTS = { maxItems: 60, corner: "bottom-right" as Corner, edgePx: 5, dwellMs: 250, clipEnabled: true, clipMax: 50 };

export default function Settings() {
  const [data, setData] = useState<SettingsData | null>(null);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = resolveDark(loadTheme()) ? "dark" : "light";
    invoke<SettingsData>("get_settings").then(setData).catch((e) => setStatus({ kind: "error", text: String(e) }));
  }, []);

  if (!data) return <div className="settings">{status ? <p className="msg error">{status.text}</p> : null}</div>;

  const patch = (fn: (d: SettingsData) => SettingsData) => {
    setData((d) => (d ? fn(d) : d));
    setDirty(true);
    setStatus(null);
  };

  const pickFolder = async () => {
    const picked = await open({ directory: true, defaultPath: data.library.folder, title: "選擇截圖資料夾" });
    if (typeof picked === "string") patch((d) => ({ ...d, library: { ...d.library, folder: picked } }));
  };

  const save = async () => {
    try {
      await invoke("save_settings", { settings: { library: data.library, hotCorner: data.hotCorner, clipboard: data.clipboard } });
      setDirty(false);
      setStatus({ kind: "ok", text: "已儲存,立即生效" });
    } catch (e) {
      setStatus({ kind: "error", text: String(e) });
    }
  };

  const toggleAutostart = async (on: boolean) => {
    try {
      const actual = await invoke<boolean>("set_autostart", { enabled: on });
      setData((d) => (d ? { ...d, autostart: actual } : d));
    } catch (e) {
      setStatus({ kind: "error", text: String(e) });
    }
  };

  const reset = () =>
    patch((d) => ({
      ...d,
      library: { ...d.library, maxItems: DEFAULTS.maxItems },
      hotCorner: { corner: DEFAULTS.corner, edgePx: DEFAULTS.edgePx, dwellMs: DEFAULTS.dwellMs },
      clipboard: { enabled: DEFAULTS.clipEnabled, maxItems: DEFAULTS.clipMax },
    }));

  return (
    <div className="settings">
      <h1>設定</h1>

      <section className="card">
        <h2>截圖資料夾</h2>
        <div className="row">
          <input
            className="text"
            value={data.library.folder}
            spellCheck={false}
            onChange={(e) => patch((d) => ({ ...d, library: { ...d.library, folder: e.target.value } }))}
          />
          <button onClick={pickFolder}>瀏覽…</button>
        </div>
        <label className="field">
          <span>保留最近張數</span>
          <input
            type="number" min={1} max={500} className="num"
            value={data.library.maxItems}
            onChange={(e) => patch((d) => ({ ...d, library: { ...d.library, maxItems: Number(e.target.value) } }))}
          />
        </label>
      </section>

      <section className="card">
        <h2>觸發角落</h2>
        <div className="corner-picker" role="radiogroup" aria-label="觸發角落">
          {CORNERS.map((c) => (
            <button
              key={c.id} role="radio" aria-checked={data.hotCorner.corner === c.id}
              className={`corner ${c.id} ${data.hotCorner.corner === c.id ? "on" : ""}`}
              onClick={() => patch((d) => ({ ...d, hotCorner: { ...d.hotCorner, corner: c.id } }))}
            >{c.label}</button>
          ))}
          <div className="screen-hint">螢幕</div>
        </div>
        <label className="field">
          <span>停留時間 <b>{data.hotCorner.dwellMs} ms</b></span>
          <input
            type="range" min={0} max={1000} step={50} value={data.hotCorner.dwellMs}
            onChange={(e) => patch((d) => ({ ...d, hotCorner: { ...d.hotCorner, dwellMs: Number(e.target.value) } }))}
          />
        </label>
        <label className="field">
          <span>熱區大小 <b>{data.hotCorner.edgePx} px</b></span>
          <input
            type="range" min={1} max={30} step={1} value={data.hotCorner.edgePx}
            onChange={(e) => patch((d) => ({ ...d, hotCorner: { ...d.hotCorner, edgePx: Number(e.target.value) } }))}
          />
        </label>
      </section>

      <section className="card">
        <h2>剪貼簿歷史</h2>
        <label className="switch-row">
          <span>
            記錄複製的文字
            <small>只保存在記憶體,結束程式就清空。密碼管理器複製的內容會自動略過。關閉時會清空目前的歷史。按 ☆ 釘選的內容會移到「釘選」分頁並保存到 data\pins.json,不受關閉或清除影響。</small>
          </span>
          <input
            type="checkbox" role="switch" checked={data.clipboard.enabled}
            onChange={(e) => patch((d) => ({ ...d, clipboard: { ...d.clipboard, enabled: e.target.checked } }))}
          />
        </label>
        <label className="field">
          <span>保留最近筆數</span>
          <input
            type="number" min={1} max={500} className="num" disabled={!data.clipboard.enabled}
            value={data.clipboard.maxItems}
            onChange={(e) => patch((d) => ({ ...d, clipboard: { ...d.clipboard, maxItems: Number(e.target.value) } }))}
          />
        </label>
      </section>

      <section className="card">
        <h2>啟動</h2>
        <label className="switch-row">
          <span>
            開機自動啟動
            <small>預設關閉。開啟時寫入目前使用者的登錄檔,關閉時會移除。</small>
          </span>
          <input type="checkbox" role="switch" checked={data.autostart} onChange={(e) => toggleAutostart(e.target.checked)} />
        </label>
      </section>

      <footer>
        <span className={`msg ${status?.kind ?? ""}`}>{status?.text ?? (dirty ? "有尚未儲存的變更" : "")}</span>
        <button onClick={reset}>還原預設</button>
        <button className="primary" onClick={save} disabled={!dirty}>儲存</button>
      </footer>
    </div>
  );
}
