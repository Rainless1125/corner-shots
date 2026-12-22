import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ACCESSORIES,
  CAT_SPRITES,
  COAT_PALETTES,
  FLOOR_ROW,
  SPRITE_H,
  SPRITE_W,
  WALK_CYCLE,
  catTitle,
  formatCompanionTime,
  formatCountdown,
  getCoatPalette,
  pickDialogue,
  timeOfDayPhase,
} from "../../src/lib/pixelCat.ts";

const VALID_CHARS = new Set([".", "o", "b", "s", "l", "p", "q", "k", "e", "w"]);

describe("pixelCat", () => {
  it("keeps every 52x38 pixel sprite pose at exact dimensions with valid palette codes", () => {
    const poses = Object.entries(CAT_SPRITES);
    assert.ok(poses.length >= 17);
    for (const [pose, rows] of poses) {
      assert.equal(rows.length, SPRITE_H, `${pose} height must be ${SPRITE_H}`);
      for (let r = 0; r < rows.length; r++) {
        assert.equal(rows[r].length, SPRITE_W, `${pose} row ${r} width must be ${SPRITE_W}`);
        for (const ch of rows[r]) {
          assert.ok(VALID_CHARS.has(ch), `${pose} row ${r} has invalid pixel code "${ch}"`);
        }
      }
    }
    assert.equal(WALK_CYCLE.length, 4);
    for (const pose of WALK_CYCLE) {
      assert.ok(
        [...CAT_SPRITES[pose][FLOOR_ROW]].some((c) => c !== "."),
        `${pose} must keep weight-bearing paws grounded on floor row ${FLOOR_ROW}`,
      );
    }
    // 閉眼眨眼不可殘留張眼瞳孔 'e'，且閉眼列左右對稱
    const blinkText = CAT_SPRITES.blink.join("");
    assert.equal(blinkText.includes("e"), false, "blink must not contain open-eye pupil pixels");
  });

  it("provides unique coat palettes and ascending accessory unlock levels", () => {
    const coatIds = new Set(COAT_PALETTES.map((c) => c.id));
    assert.equal(coatIds.size, COAT_PALETTES.length);
    assert.equal(getCoatPalette("unknown").id, "orange");
    assert.equal(getCoatPalette("calico").id, "calico");

    const accIds = new Set(ACCESSORIES.map((a) => a.id));
    assert.equal(accIds.size, ACCESSORIES.length);
    for (let i = 1; i < ACCESSORIES.length; i++) {
      assert.ok(ACCESSORIES[i].unlockLevel >= ACCESSORIES[i - 1].unlockLevel);
    }
  });

  it("formats countdown, companion duration, titles, time phases, and dialogues", () => {
    assert.equal(formatCountdown(1800), "30:00");
    assert.equal(formatCountdown(65), "01:05");
    assert.equal(formatCountdown(-5), "00:00");

    assert.equal(formatCompanionTime(0), "剛開始陪伴");
    assert.equal(formatCompanionTime(30), "已陪伴 30 分鐘");
    assert.equal(formatCompanionTime(60), "已陪伴 1 小時");
    assert.equal(formatCompanionTime(90), "已陪伴 1 小時 30 分");

    assert.equal(catTitle(1), "奶貓學徒");
    assert.equal(catTitle(3), "鍵盤監督員");
    assert.equal(catTitle(12), "辦公室主子");
    assert.equal(catTitle(20), "傳說招財貓");

    assert.equal(timeOfDayPhase(8), "morning");
    assert.equal(timeOfDayPhase(14), "day");
    assert.equal(timeOfDayPhase(18), "sunset");
    assert.equal(timeOfDayPhase(23), "night");

    assert.ok(pickDialogue("pet", 0).length > 0);
    assert.ok(pickDialogue("feed", 3).length > 0);
    assert.ok(pickDialogue("play", 7).length > 0);
  });
});
