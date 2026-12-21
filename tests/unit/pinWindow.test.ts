import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_PIN_OPACITY,
  MAX_PIN_ZOOM,
  MIN_PIN_OPACITY,
  MIN_PIN_ZOOM,
  clampPinOpacity,
  clampPinZoom,
  formatOpacityPct,
  formatZoomPct,
  stepPinOpacity,
  stepPinZoom,
} from "../../src/lib/pinWindow.ts";

describe("pinWindow", () => {
  it("clamps zoom within bounds and handles invalid values", () => {
    assert.equal(clampPinZoom(1), 1);
    assert.equal(clampPinZoom(0.1), MIN_PIN_ZOOM);
    assert.equal(clampPinZoom(9), MAX_PIN_ZOOM);
    assert.equal(clampPinZoom(Number.NaN), 1);
    assert.equal(clampPinZoom(0), 1);
    assert.equal(clampPinZoom(-2), 1);
  });

  it("steps zoom smoothly up/down and snaps back to 100% when crossing near 1.0", () => {
    const up = stepPinZoom(1, 1);
    assert.equal(up, 1.12);
    // 放大一步再縮回一步應乾淨回到 1.0，不殘留 0.99/1.01
    assert.equal(stepPinZoom(up, -1), 1);

    const down = stepPinZoom(1, -1);
    assert.ok(down < 1 && down > 0.85);
    assert.equal(stepPinZoom(down, 1), 1);

    assert.equal(stepPinZoom(MAX_PIN_ZOOM, 1), MAX_PIN_ZOOM);
    assert.equal(stepPinZoom(MIN_PIN_ZOOM, -1), MIN_PIN_ZOOM);
  });

  it("steps and clamps opacity between 20% and 100% without float drift", () => {
    assert.equal(stepPinOpacity(1, -1), 0.9);
    assert.equal(stepPinOpacity(0.9, -1), 0.8);
    assert.equal(stepPinOpacity(0.8, -1), 0.7);
    assert.equal(stepPinOpacity(0.3, -1), 0.2);
    assert.equal(stepPinOpacity(0.2, -1), MIN_PIN_OPACITY);
    assert.equal(stepPinOpacity(1, 1), MAX_PIN_OPACITY);
    assert.equal(clampPinOpacity(Number.NaN), 1);
  });

  it("formats zoom and opacity percentages", () => {
    assert.equal(formatZoomPct(1), "100%");
    assert.equal(formatZoomPct(1.25), "125%");
    assert.equal(formatZoomPct(0.25), "25%");
    assert.equal(formatOpacityPct(0.75), "75%");
    assert.equal(formatOpacityPct(0.2), "20%");
  });
});
