import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { loadTheme, resolveDark } from "./lib/theme";
import { CUSTOM_PIN_VARS, EMPTY_PIN_VARS, type PinVarsValues } from "./lib/pinVars";
import { HotkeyRecorder } from "./HotkeyRecorder";
import { UpdateCard } from "./UpdateCard";

type Corner = "top-left" | "top-right" | "bottom-left" | "bottom-right";
type HotkeyKind = "popup" | "ocr" | "color";
type SettingsTab = "general" | "hotkey" | "vars" | "backup";

interface HotkeyConfig {
  enabled: boolean;
  keys: string;
  ocrEnabled: boolean;
  ocrKeys: string;
  colorEnabled: boolean;
  colorKeys: string;
}
interface SettingsData {
  library: { folder: string; maxItems: number };
  hotCorner: { enabled: boolean; skipFullscreen: boolean; corner: Corner; edgePx: number; dwellMs: number };
  clipboard: { enabled: boolean; maxItems: number };
  popup: { closeMode: "leave" | "button" };
  hotkey: HotkeyConfig;
  pinVars: PinVarsValues;
  autostart: boolean;
}
interface BackupSummary {
  pins: number;
  shortcuts: number;
  notes: number;
  palettes?: number;
  hotkeyWarning?: string | null;
}

const SETTINGS_TABS: { id: SettingsTab; label: string }[] = [
  { id: "general", label: "一般" },
  { id: "hotkey", label: "快捷鍵" },
  { id: "vars", label: "釘選變數" },
  { id: "backup", label: "備份與更新" },
];

const CORNERS: { id: Corner; label: string }[] = [
  { id: "top-left", label: "左上" },
  { id: "top-right", label: "右上" },
  { id: "bottom-left", label: "左下" },
  { id: "bottom-right", label: "右下" },
];

const DEFAULTS = {
  maxItems: 60, hotCornerEnabled: true, skipFullscreen: true, corner: "bottom-right" as Corner, edgePx: 5, dwellMs: 250, clipEnabled: true, clipMax: 50,
  closeMode: "leave" as const,
  hotkeyEnabled: false, hotkeyKeys: "Ctrl+Alt+Space",
  ocrEnabled: false, ocrKeys: "Ctrl+Alt+KeyO",
  colorEnabled: false, colorKeys: "Ctrl+Alt+KeyC",
};

const CLOSE_MODES: { id: "leave" | "button"; label: string; desc: string }[] = [
  { id: "leave", label: "滑鼠移開即關閉", desc: "游標離開視窗就自動收起;複製後也會自動收起。" },
  { id: "button", label: "點選 × 關閉", desc: "按右上角 × 才收起;複製後不收起,方便連續複製。" },
];

function parseTab(raw: string | null | undefined): SettingsTab | null {
  return raw === "general" || raw === "hotkey" || raw === "vars" || raw === "backup" ? raw : null;
}

function initialTab(): SettingsTab {
  const params = new URLSearchParams(window.location.search);
  if (params.get("check") === "1") return "backup";
  return parseTab(params.get("tab")) ?? "general";
}

function defaultBackupName(): string {
  const d = new Date();
  const p2 = (n: number) => String(n).padStart(2, "0");
  return `corner-shots-backup-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}.json`;
}

function fileNameOf(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

function normalizeSettings(s: SettingsData): SettingsData {
  return {
    ...s,
    hotCorner: { ...s.hotCorner, skipFullscreen: s.hotCorner.skipFullscreen ?? true },
    pinVars: { ...EMPTY_PIN_VARS, ...(s.pinVars ?? {}) },
  };
}

export default function Settings() {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [data, setData] = useState<SettingsData | null>(null);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [hotkeyHint, setHotkeyHint] = useState<string | null>(null);
  const [recording, setRecording] = useState<HotkeyKind | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [pendingImport, setPendingImport] = useState<string | null>(null);
  const [backupMsg, setBackupMsg] = useState<{ kind: "ok" | "warn" | "error"; text: string } | null>(null);
  const suspendedRef = useRef(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  const loadSettings = useCallback(async () => {
    const s = await invoke<SettingsData>("get_settings");
    setData(normalizeSettings(s));
  }, []);

  const beginRecord = (kind: HotkeyKind) => {
    setHotkeyHint(null);
    if (!suspendedRef.current) {
      suspendedRef.current = true;
      invoke("suspend_hotkey");
    }
    setRecording(kind);
  };

  const endRecord = useCallback(() => {
    setRecording(null);
    if (suspendedRef.current) {
      suspendedRef.current = false;
      invoke("resume_hotkey");
    }
  }, []);

  const selectTab = useCallback((next: SettingsTab) => {
    endRecord();
    setTab(next);
    bodyRef.current?.scrollTo({ top: 0 });
  }, [endRecord]);

  useEffect(() => () => {
    if (suspendedRef.current) {
      suspendedRef.current = false;
      invoke("resume_hotkey");
    }
  }, []);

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
    const unCheck = listen("check-update", () => selectTab("backup"));
    const unTab = listen<string>("settings-tab", (e) => {
      const next = parseTab(e.payload);
      if (next) selectTab(next);
    });
    loadSettings().catch((e) => setStatus({ kind: "error", text: String(e) }));
    return () => {
      window.removeEventListener("storage", onStorage);
      mq.removeEventListener("change", syncTheme);
      unTheme.then((f) => f());
      unCheck.then((f) => f());
      unTab.then((f) => f());
    };
  }, [loadSettings, selectTab]);

  if (!data) return <div className="settings"><div className="settings-body">{status ? <p className="msg error">{status.text}</p> : null}</div></div>;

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
    endRecord();
    try {
      await invoke("save_settings", {
        settings: {
          library: data.library,
          hotCorner: data.hotCorner,
          clipboard: data.clipboard,
          popup: data.popup,
          hotkey: data.hotkey,
          pinVars: data.pinVars,
        },
      });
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

  const reset = () => {
    endRecord();
    patch((d) => ({
      ...d,
      library: { ...d.library, maxItems: DEFAULTS.maxItems },
      hotCorner: {
        enabled: DEFAULTS.hotCornerEnabled,
        skipFullscreen: DEFAULTS.skipFullscreen,
        corner: DEFAULTS.corner,
        edgePx: DEFAULTS.edgePx,
        dwellMs: DEFAULTS.dwellMs,
      },
      clipboard: { enabled: DEFAULTS.clipEnabled, maxItems: DEFAULTS.clipMax },
      popup: { closeMode: DEFAULTS.closeMode },
      hotkey: {
        enabled: DEFAULTS.hotkeyEnabled, keys: DEFAULTS.hotkeyKeys,
        ocrEnabled: DEFAULTS.ocrEnabled, ocrKeys: DEFAULTS.ocrKeys,
        colorEnabled: DEFAULTS.colorEnabled, colorKeys: DEFAULTS.colorKeys,
      },
    }));
  };

  const exportBackup = async () => {
    if (backupBusy) return;
    setBackupBusy(true);
    setPendingImport(null);
    setBackupMsg(null);
    try {
      const dest = await saveDialog({
        title: "匯出設定與資料備份",
        defaultPath: defaultBackupName(),
        filters: [{ name: "JSON 備份檔", extensions: ["json"] }],
      });
      if (!dest) return;
      const summary = await invoke<BackupSummary>("export_backup", { path: dest });
      setBackupMsg({
        kind: "ok",
        text: `已匯出備份(釘選 ${summary.pins} 筆、捷徑 ${summary.shortcuts} 個、便條 ${summary.notes} 張、色票 ${summary.palettes ?? 0} 組)`,
      });
    } catch (e) {
      setBackupMsg({ kind: "error", text: String(e) });
    } finally {
      setBackupBusy(false);
    }
  };

  const pickBackupToImport = async () => {
    if (backupBusy) return;
    setBackupMsg(null);
    try {
      const picked = await open({
        title: "選擇備份檔",
        filters: [{ name: "JSON 備份檔", extensions: ["json"] }],
      });
      if (typeof picked === "string") setPendingImport(picked);
    } catch (e) {
      setBackupMsg({ kind: "error", text: String(e) });
    }
  };

  const confirmImport = async () => {
    if (!pendingImport || backupBusy) return;
    const path = pendingImport;
    setBackupBusy(true);
    setBackupMsg(null);
    try {
      const summary = await invoke<BackupSummary>("import_backup", { path });
      setPendingImport(null);
      await loadSettings();
      setDirty(false);
      setStatus(null);
      const counts = `釘選 ${summary.pins} 筆、捷徑 ${summary.shortcuts} 個、便條 ${summary.notes} 張、色票 ${summary.palettes ?? 0} 組`;
      if (summary.hotkeyWarning) {
        setBackupMsg({
          kind: "warn",
          text: `已還原備份(${counts}),但快捷鍵因本機衝突暫時停用:${summary.hotkeyWarning}`,
        });
      } else {
        setBackupMsg({ kind: "ok", text: `已還原備份並立即生效(${counts})` });
      }
    } catch (e) {
      setPendingImport(null);
      setBackupMsg({ kind: "error", text: String(e) });
    } finally {
      setBackupBusy(false);
    }
  };

  return (
    <div className="settings">
      <div className="settings-head">
        <h1>設定</h1>
        <div className="tabs settings-tabs" role="tablist" aria-label="設定分類">
          {SETTINGS_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={tab === t.id ? "on" : ""}
              onClick={() => selectTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="settings-body" ref={bodyRef}>
        <div role="tabpanel" hidden={tab !== "general"}>
          <section className="card">
            <h2>觸發角落</h2>
            <label className="switch-row" style={{ marginBottom: 12 }}>
              <span>
                游標停在角落自動彈出
                <small>關閉後不會因滑鼠移到角落而彈出,仍可用快捷鍵或系統匣開啟;視窗一樣出現在下方選擇的角落。</small>
              </span>
              <input
                type="checkbox" role="switch" checked={data.hotCorner.enabled}
                onChange={(e) => patch((d) => ({ ...d, hotCorner: { ...d.hotCorner, enabled: e.target.checked } }))}
              />
            </label>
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
                disabled={!data.hotCorner.enabled}
                onChange={(e) => patch((d) => ({ ...d, hotCorner: { ...d.hotCorner, dwellMs: Number(e.target.value) } }))}
              />
            </label>
            <label className="field">
              <span>熱區大小 <b>{data.hotCorner.edgePx} px</b></span>
              <input
                type="range" min={1} max={30} step={1} value={data.hotCorner.edgePx}
                disabled={!data.hotCorner.enabled}
                onChange={(e) => patch((d) => ({ ...d, hotCorner: { ...d.hotCorner, edgePx: Number(e.target.value) } }))}
              />
            </label>
            <label className="switch-row" style={{ marginTop: 12 }}>
              <span>
                全螢幕程式時暫停熱角
                <small>只檢查游標所在螢幕是否有全螢幕前景視窗(遊戲、簡報、全螢幕影片),不影響另一顆螢幕。</small>
              </span>
              <input
                type="checkbox" role="switch" checked={data.hotCorner.skipFullscreen}
                disabled={!data.hotCorner.enabled}
                onChange={(e) => patch((d) => ({ ...d, hotCorner: { ...d.hotCorner, skipFullscreen: e.target.checked } }))}
              />
            </label>
          </section>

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
            <h2>剪貼簿歷史</h2>
            <label className="switch-row">
              <span>
                記錄剪貼簿(文字、圖片與檔案)
                <small>文字與圖片會記錄在「剪貼」分頁(圖片僅暫存於記憶體,最多 15 張 / 32 MB),檔案總管複製(Ctrl+C)的檔案會記錄在「檔案」分頁。一般歷史與檔案清單結束程式就清空;密碼管理器複製的內容會自動略過。關閉時會清空目前的歷史。按 ☆ 釘選的文字會移到「釘選」分頁並保存到 data\pins.json,不受關閉或清除影響。</small>
              </span>
              <input
                type="checkbox" role="switch" checked={data.clipboard.enabled}
                onChange={(e) => patch((d) => ({ ...d, clipboard: { ...d.clipboard, enabled: e.target.checked } }))}
              />
            </label>
            <label className="field">
              <span>保留最近筆數(剪貼、檔案各自計算)</span>
              <input
                type="number" min={1} max={500} className="num" disabled={!data.clipboard.enabled}
                value={data.clipboard.maxItems}
                onChange={(e) => patch((d) => ({ ...d, clipboard: { ...d.clipboard, maxItems: Number(e.target.value) } }))}
              />
            </label>
          </section>

          <section className="card">
            <h2>視窗與啟動</h2>
            <div className="field-col">
              <span>關閉方式</span>
              <div className="seg" role="radiogroup" aria-label="關閉方式">
                {CLOSE_MODES.map((m) => (
                  <button
                    key={m.id} role="radio" aria-checked={data.popup.closeMode === m.id}
                    className={data.popup.closeMode === m.id ? "on" : ""}
                    onClick={() => patch((d) => ({ ...d, popup: { closeMode: m.id } }))}
                  >{m.label}</button>
                ))}
              </div>
              <small>{CLOSE_MODES.find((m) => m.id === data.popup.closeMode)?.desc}</small>
            </div>
            <hr className="card-sep" />
            <label className="switch-row">
              <span>
                開機自動啟動
                <small>預設關閉。開啟時寫入目前使用者的登錄檔,關閉時會移除。</small>
              </span>
              <input type="checkbox" role="switch" checked={data.autostart} onChange={(e) => toggleAutostart(e.target.checked)} />
            </label>
          </section>
        </div>

        <div role="tabpanel" hidden={tab !== "hotkey"}>
          <section className="card">
            <h2>全域快捷鍵</h2>
            <label className="switch-row">
              <span>
                快捷鍵叫出視窗
                <small>按一次叫出、再按一次關閉,出現在設定的觸發角落。「滑鼠移開即關閉」模式下,要先把游標移進視窗,之後移開才會關閉。</small>
              </span>
              <input
                type="checkbox" role="switch" checked={data.hotkey.enabled}
                onChange={(e) => {
                  if (!e.target.checked && recording === "popup") endRecord();
                  patch((d) => ({ ...d, hotkey: { ...d.hotkey, enabled: e.target.checked } }));
                }}
              />
            </label>
            <div className="field">
              <span>視窗快捷鍵</span>
              <HotkeyRecorder
                value={data.hotkey.keys}
                disabled={!data.hotkey.enabled}
                recording={recording === "popup"}
                ariaLabel="視窗快捷鍵"
                onStart={() => beginRecord("popup")}
                onStop={endRecord}
                onHint={setHotkeyHint}
                onChange={(keys) => patch((d) => ({ ...d, hotkey: { ...d.hotkey, keys } }))}
              />
            </div>

            <hr className="card-sep" />

            <label className="switch-row">
              <span>
                快捷鍵直接螢幕取字
                <small>不需先開啟視窗,按下直接凍結畫面框選文字並離線辨識複製。</small>
              </span>
              <input
                type="checkbox" role="switch" checked={data.hotkey.ocrEnabled}
                onChange={(e) => {
                  if (!e.target.checked && recording === "ocr") endRecord();
                  patch((d) => ({ ...d, hotkey: { ...d.hotkey, ocrEnabled: e.target.checked } }));
                }}
              />
            </label>
            <div className="field">
              <span>螢幕取字快捷鍵</span>
              <HotkeyRecorder
                value={data.hotkey.ocrKeys}
                disabled={!data.hotkey.ocrEnabled}
                recording={recording === "ocr"}
                ariaLabel="螢幕取字快捷鍵"
                onStart={() => beginRecord("ocr")}
                onStop={endRecord}
                onHint={setHotkeyHint}
                onChange={(ocrKeys) => patch((d) => ({ ...d, hotkey: { ...d.hotkey, ocrKeys } }))}
              />
            </div>

            <label className="switch-row" style={{ marginTop: 14 }}>
              <span>
                快捷鍵直接螢幕取色
                <small>不需先開啟視窗,按下直接開啟放大鏡取色並複製色碼。</small>
              </span>
              <input
                type="checkbox" role="switch" checked={data.hotkey.colorEnabled}
                onChange={(e) => {
                  if (!e.target.checked && recording === "color") endRecord();
                  patch((d) => ({ ...d, hotkey: { ...d.hotkey, colorEnabled: e.target.checked } }));
                }}
              />
            </label>
            <div className="field">
              <span>螢幕取色快捷鍵</span>
              <HotkeyRecorder
                value={data.hotkey.colorKeys}
                disabled={!data.hotkey.colorEnabled}
                recording={recording === "color"}
                ariaLabel="螢幕取色快捷鍵"
                onStart={() => beginRecord("color")}
                onStop={endRecord}
                onHint={setHotkeyHint}
                onChange={(colorKeys) => patch((d) => ({ ...d, hotkey: { ...d.hotkey, colorKeys } }))}
              />
            </div>

            {hotkeyHint && <p className="msg error" style={{ margin: "8px 0 0" }}>{hotkeyHint}</p>}
          </section>
        </div>

        <div role="tabpanel" hidden={tab !== "vars"}>
          <section className="card">
            <h2>釘選自訂變數</h2>
            <p className="card-desc">在「釘選」分頁寫入下方變數(例如 <code>{"{{MyName}}"}</code>),點擊複製時會自動替換為這裡填寫的內容;僅保存在本機 <code>data\settings.json</code>。</p>
            <div className="var-grid">
              {CUSTOM_PIN_VARS.map((v) => (
                <label key={v.field} className="var-field">
                  <span className="var-label">
                    {v.label}
                    <code>{v.token}</code>
                  </span>
                  {v.multiline ? (
                    <textarea
                      className="text var-area"
                      rows={2}
                      value={data.pinVars[v.field]}
                      placeholder={v.placeholder}
                      spellCheck={false}
                      onChange={(e) => patch((d) => ({ ...d, pinVars: { ...d.pinVars, [v.field]: e.target.value } }))}
                    />
                  ) : (
                    <input
                      className="text"
                      value={data.pinVars[v.field]}
                      placeholder={v.placeholder}
                      spellCheck={false}
                      onChange={(e) => patch((d) => ({ ...d, pinVars: { ...d.pinVars, [v.field]: e.target.value } }))}
                    />
                  )}
                </label>
              ))}
            </div>
          </section>
        </div>

        <div role="tabpanel" hidden={tab !== "backup"}>
          <section className="card">
            <h2>備份與還原</h2>
            <p className="card-desc">
              將設定、釘選與自訂變數、捷徑、便條與簡報色票庫匯出成單一 JSON 備份檔,方便換機或還原(不含暫存剪貼簿歷史、縮圖快取與開機自動啟動)。
            </p>
            <div className="backup-actions">
              <button type="button" onClick={exportBackup} disabled={backupBusy}>匯出備份…</button>
              <button type="button" onClick={pickBackupToImport} disabled={backupBusy}>匯入還原…</button>
            </div>
            {dirty && (
              <p className="backup-note">提示:下方尚有未儲存的設定變更,匯出時會以目前「已儲存」的設定為主。</p>
            )}
            {pendingImport && (
              <div className="backup-confirm">
                <p>確定從「<b>{fileNameOf(pendingImport)}</b>」還原備份?這會覆蓋目前的設定、釘選、捷徑、便條與簡報色票庫。</p>
                <div className="backup-actions">
                  <button type="button" className="primary" onClick={confirmImport} disabled={backupBusy}>確定還原</button>
                  <button type="button" onClick={() => setPendingImport(null)} disabled={backupBusy}>取消</button>
                </div>
              </div>
            )}
            {backupMsg && <p className={`backup-msg ${backupMsg.kind}`}>{backupMsg.text}</p>}
          </section>

          <UpdateCard />
        </div>
      </div>

      <footer>
        <span className={`msg ${status?.kind ?? ""}`}>{status?.text ?? (dirty ? "有尚未儲存的變更" : "")}</span>
        <button onClick={reset}>還原預設</button>
        <button className="primary" onClick={save} disabled={!dirty}>儲存</button>
      </footer>
    </div>
  );
}
