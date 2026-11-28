/** 解析 "v1.2.3" 或 "1.2.3";格式不符回傳 null。預發佈標記(-beta 等)視為不是正式版。 */
export function parseVersion(v: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** latest 是否比 current 新 */
export function isNewer(latest: string, current: string): boolean {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

export interface ReleaseInfo {
  version: string;
  publishedAt: string;
  pageUrl: string;
  /** zip 的直接下載連結;找不到時為 null(改開 Release 頁面) */
  zipUrl: string | null;
}

/** 從 GitHub「最新 Release」API 回應中取出需要的資訊 */
export function pickRelease(json: unknown): ReleaseInfo | null {
  const r = json as {
    tag_name?: string; html_url?: string; published_at?: string; draft?: boolean; prerelease?: boolean;
    assets?: { name?: string; browser_download_url?: string }[];
  };
  if (!r || typeof r.tag_name !== "string" || typeof r.html_url !== "string" || r.draft || r.prerelease) return null;
  if (!parseVersion(r.tag_name)) return null;
  const zip = (r.assets ?? []).find((a) => typeof a.name === "string" && a.name.endsWith("-windows.zip"));
  return {
    version: r.tag_name.replace(/^v/, ""),
    publishedAt: r.published_at ?? "",
    pageUrl: r.html_url,
    zipUrl: zip?.browser_download_url ?? null,
  };
}
