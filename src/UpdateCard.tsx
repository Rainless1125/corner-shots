import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { listen } from "@tauri-apps/api/event";
import { isNewer, pickRelease, type ReleaseInfo } from "./lib/version";

const LATEST_API = "https://api.github.com/repos/Rainless1125/corner-shots/releases/latest";
const RELEASES_PAGE = "https://github.com/Rainless1125/corner-shots/releases";
const TIMEOUT_MS = 10_000;

type State =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "latest" }
  | { kind: "available"; release: ReleaseInfo }
  | { kind: "error"; message: string };

const formatDate = (iso: string) => {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
};

/**
 * 關於與更新。只在使用者按下「檢查更新」(或從系統匣選「檢查更新…」)時才連線 GitHub,
 * 只讀取最新版本資訊,不送出任何資料。由 WebView 發出請求,會沿用 Windows 的系統代理設定。
 */
export function UpdateCard() {
  const [version, setVersion] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  const versionRef = useRef("");

  const check = useCallback(async () => {
    setState({ kind: "checking" });
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const current = versionRef.current || (await getVersion());
      const res = await fetch(LATEST_API, { headers: { Accept: "application/vnd.github+json" }, signal: ctrl.signal, cache: "no-store" });
      if (res.status === 403 || res.status === 429) throw new Error("GitHub 暫時限制查詢次數,請過幾分鐘再試");
      // 私人倉庫對未登入的查詢會回 404;尚未發佈任何正式版時也是 404
      if (res.status === 404) throw new Error("找不到版本資訊:倉庫可能是私人的,或尚未發佈正式版。請改用下方按鈕開啟 Releases 頁面(需登入 GitHub)");
      if (!res.ok) throw new Error(`GitHub 回應錯誤(${res.status})`);
      const release = pickRelease(await res.json());
      if (!release) throw new Error("無法解讀最新版本資訊");
      setState(isNewer(release.version, current) ? { kind: "available", release } : { kind: "latest" });
    } catch (e) {
      const msg = e instanceof Error && e.name !== "AbortError" && e.message && !/fetch/i.test(e.message)
        ? e.message
        : "無法連線到 GitHub,可能是網路或公司防火牆的限制";
      setState({ kind: "error", message: msg });
    } finally {
      clearTimeout(timer);
    }
  }, []);

  useEffect(() => {
    getVersion().then((v) => { versionRef.current = v; setVersion(v); }).catch(() => {});
    // 從系統匣「檢查更新…」開啟時自動檢查
    if (new URLSearchParams(window.location.search).get("check") === "1") check();
    const un = listen("check-update", () => check());
    return () => { un.then((f) => f()); };
  }, [check]);

  const open = (url: string) => invoke("open_project_url", { url }).catch(() => {});

  return (
    <section className="card">
      <h2>關於與更新</h2>
      <div className="field">
        <span>corner-shots {version ? `v${version}` : ""}</span>
        <button onClick={check} disabled={state.kind === "checking"}>
          {state.kind === "checking" ? "檢查中…" : "檢查更新"}
        </button>
      </div>

      {state.kind === "latest" && <p className="update-msg ok">已是最新版本</p>}

      {state.kind === "available" && (
        <div className="update-box">
          <div>
            <b>有新版本 v{state.release.version}</b>
            {formatDate(state.release.publishedAt) && <span className="update-date">{formatDate(state.release.publishedAt)} 發佈</span>}
          </div>
          <div className="update-actions">
            <button className="primary" onClick={() => open(state.release.zipUrl ?? state.release.pageUrl)}>下載 zip</button>
            <button onClick={() => open(state.release.pageUrl)}>查看更新內容</button>
          </div>
          <small>下載後解壓縮,先在系統匣「結束」舊版,再用新的 corner-shots.exe 取代舊檔(放在同一個資料夾,設定與資料會保留)。</small>
        </div>
      )}

      {state.kind === "error" && (
        <div className="update-box">
          <p className="update-msg error">{state.message}</p>
          <div className="update-actions">
            <button onClick={() => open(RELEASES_PAGE)}>開啟 Releases 頁面</button>
          </div>
        </div>
      )}

      <small className="update-note">只在按下「檢查更新」時連線 GitHub 讀取版本資訊,不會傳送任何資料。</small>
    </section>
  );
}
