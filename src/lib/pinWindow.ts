/** 「圖片釘選到螢幕最上層」浮窗的縮放與透明度純函式，方便單元測試與共用。 */

export const MIN_PIN_ZOOM = 0.25;
export const MAX_PIN_ZOOM = 4.0;
export const MIN_PIN_OPACITY = 0.2;
export const MAX_PIN_OPACITY = 1.0;
export const PIN_OPACITY_STEP = 0.1;
export const PIN_OPACITY_PRESETS = [1.0, 0.75, 0.5] as const;

const ZOOM_FACTOR = 1.12;

export function clampPinZoom(zoom: number): number {
  if (!Number.isFinite(zoom) || zoom <= 0) return 1;
  return Math.max(MIN_PIN_ZOOM, Math.min(MAX_PIN_ZOOM, Math.round(zoom * 100) / 100));
}

/** 滾輪或 +/- 鍵等比縮放一步；跨過 100% 附近時自動吸附回 1.0，手感更俐落。 */
export function stepPinZoom(current: number, direction: 1 | -1): number {
  const cur = clampPinZoom(current);
  const raw = direction > 0 ? cur * ZOOM_FACTOR : cur / ZOOM_FACTOR;
  const snapped = Math.abs(raw - 1) <= 0.045 && cur !== 1 ? 1 : raw;
  return clampPinZoom(snapped);
}

export function clampPinOpacity(opacity: number): number {
  if (!Number.isFinite(opacity)) return 1;
  return Math.max(MIN_PIN_OPACITY, Math.min(MAX_PIN_OPACITY, Math.round(opacity * 100) / 100));
}

/** Ctrl+滾輪調整浮窗透明度一步（10% 一格，範圍 20%～100%）。 */
export function stepPinOpacity(current: number, direction: 1 | -1): number {
  const cur = clampPinOpacity(current);
  return clampPinOpacity(cur + direction * PIN_OPACITY_STEP);
}

export function formatZoomPct(zoom: number): string {
  return `${Math.round(clampPinZoom(zoom) * 100)}%`;
}

export function formatOpacityPct(opacity: number): string {
  return `${Math.round(clampPinOpacity(opacity) * 100)}%`;
}
