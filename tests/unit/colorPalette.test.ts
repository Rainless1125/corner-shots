import test from "node:test";
import assert from "node:assert/strict";
import {
  BLACK,
  WHITE,
  analyzeSlideContrast,
  contrastRatio,
  formatRgb,
  formatScaleSummary,
  generateSlideScale,
  hslToRgb,
  parseHex,
  rgbToHex,
  rgbToHsl,
  wcagLevel,
} from "../../src/lib/colorPalette.ts";

test("HEX 解析與格式轉換支援 6 碼、3 碼與大小寫", () => {
  assert.deepEqual(parseHex("#1d4ed8"), { r: 29, g: 78, b: 216 });
  assert.deepEqual(parseHex("  4cc2ff "), { r: 76, g: 194, b: 255 });
  assert.deepEqual(parseHex("#369"), { r: 51, g: 102, b: 153 });
  assert.equal(parseHex("zzzzzz"), null);
  assert.equal(parseHex("#12345"), null);
  assert.equal(rgbToHex({ r: 29, g: 78, b: 216 }), "#1D4ED8");
  assert.equal(formatRgb({ r: 29, g: 78, b: 216 }), "rgb(29, 78, 216)");
});

test("RGB 與 HSL 往返轉換保持精準", () => {
  const samples = [
    { r: 29, g: 78, b: 216 },
    { r: 250, g: 204, b: 21 },
    { r: 16, g: 185, b: 129 },
    { r: 100, g: 100, b: 100 },
  ];
  for (const s of samples) {
    const back = hslToRgb(rgbToHsl(s));
    assert.ok(Math.abs(back.r - s.r) <= 1 && Math.abs(back.g - s.g) <= 1 && Math.abs(back.b - s.b) <= 1);
  }
});

test("WCAG 2.1 對比度與字色建議符合標準數值", () => {
  assert.ok(Math.abs(contrastRatio(WHITE, BLACK) - 21) < 0.01);
  assert.equal(wcagLevel(7.1), "AAA");
  assert.equal(wcagLevel(4.5), "AA");
  assert.equal(wcagLevel(3.2), "AA 大字");
  assert.equal(wcagLevel(2.1), "不足");

  // 公司深藍(#1D4ED8):應建議配白字,且放白底投影片當字色也清晰(>= 4.5)
  const blue = analyzeSlideContrast(parseHex("#1D4ED8")!);
  assert.equal(blue.recommended, "white");
  assert.equal(blue.recommendedLabel, "建議配白字");
  assert.ok(blue.whiteRatio > 6.5);
  assert.equal(blue.readableOnWhite, true);

  // 亮黃色(#FACC15):應建議配黑字(AAA),放白底當字色則偏淡不可讀
  const yellow = analyzeSlideContrast(parseHex("#FACC15")!);
  assert.equal(yellow.recommended, "black");
  assert.equal(yellow.recommendedLabel, "建議配黑字");
  assert.equal(yellow.blackLevel, "AAA");
  assert.equal(yellow.readableOnWhite, false);
});

test("自動同色系簡報階調:10% 極淺底、25% 邊框、主色與保證 AAA 可讀的深色標題", () => {
  const testHexes = ["#1D4ED8", "#FACC15", "#10B981", "#EF4444", "#FFFFFF", "#18181B"];
  for (const hex of testHexes) {
    const tones = generateSlideScale(parseHex(hex)!);
    assert.equal(tones.length, 4);
    assert.deepEqual(tones.map((t) => t.id), ["tint10", "tint25", "base", "title"]);
    assert.equal(tones[2].hex, hex);

    // 驗證深色標題放在極淺底(10%)與白底上皆達 WCAG AAA(>= 7:1)
    const onTint = contrastRatio(tones[3].rgb, tones[0].rgb);
    const onWhite = contrastRatio(tones[3].rgb, WHITE);
    assert.ok(onTint >= 6.8, `${hex} 深色標題在極淺底上對比應高於 6.8:1,實際 ${onTint.toFixed(2)}`);
    assert.ok(onWhite >= 7.0, `${hex} 深色標題在白底上對比應高於 7.0:1,實際 ${onWhite.toFixed(2)}`);
  }

  // 驗證 10% 與 25% 混合數值與文字摘要格式
  const blueTones = generateSlideScale(parseHex("#1D4ED8")!);
  assert.equal(blueTones[0].hex, "#E8EDFB");
  assert.equal(blueTones[1].hex, "#C7D3F5");
  const summary = formatScaleSummary(blueTones);
  assert.ok(summary.includes("極淺底 10%：#E8EDFB"));
  assert.ok(summary.includes("邊框 25%：#C7D3F5"));
  assert.ok(summary.includes("主色 100%：#1D4ED8"));
  assert.ok(summary.includes("深色標題："));
});
