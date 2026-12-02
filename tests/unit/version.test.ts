import { test } from "node:test";
import assert from "node:assert/strict";
import { isNewer, parseVersion, pickRelease } from "../../src/lib/version.ts";

test("版本比較", () => {
  assert.equal(isNewer("v0.6.0", "0.5.0"), true);
  assert.equal(isNewer("v0.10.0", "0.9.0"), true); // 不是字串比較
  assert.equal(isNewer("v0.5.0", "0.5.0"), false);
  assert.equal(isNewer("0.4.9", "0.5.0"), false);
  assert.equal(isNewer("v0.6.0-beta", "0.5.0"), false); // 預發佈不算
  assert.deepEqual(parseVersion(" v1.2.3 "), [1, 2, 3]);
});

test("解析 GitHub Release 回應", () => {
  const r = pickRelease({
    tag_name: "v0.6.0", html_url: "page", published_at: "2026-12-01T00:00:00Z",
    assets: [{ name: "corner-shots.exe", browser_download_url: "x.exe" }, { name: "corner-shots-v0.6.0-windows.zip", browser_download_url: "x.zip" }],
  });
  assert.equal(r?.version, "0.6.0");
  assert.equal(r?.zipUrl, "x.zip");
  assert.equal(pickRelease({ tag_name: "v0.7.0", html_url: "u", prerelease: true }), null);
  assert.equal(pickRelease({ message: "Not Found" }), null);
  assert.equal(pickRelease({ tag_name: "v0.6.0", html_url: "page", assets: [] })?.zipUrl, null);
});
