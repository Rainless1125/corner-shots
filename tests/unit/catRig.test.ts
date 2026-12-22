import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  BELLY, BOW, COAT_COLORS, CROUCH, EAT, GRID_H, GRID_W, LEAP, M, ORIGIN_Y, SIT, SLEEP, STAND,
  catColorTable, rasterCat, type CoatId, type Rig,
} from "../../src/lib/catRig.ts";
import { GROUND_Y, createCatAnim, hitZone, renderAnim, updateAnim } from "../../src/lib/catAnim.ts";
import { HALF_W, createCatSim, moveCursor, pokeRoom, stepCat, strokeStart, type CatSim } from "../../src/lib/catSim.ts";

const POSES: Record<string, Rig> = { SIT, STAND, EAT, BOW, CROUCH, LEAP, SLEEP, BELLY };
const COATS = Object.keys(COAT_COLORS) as CoatId[];
const CALM = { mood: 60, hunger: 80, teasing: false };

function settle(s: CatSim, ms = 1_200) {
  const a = createCatAnim(s);
  for (let t = 0; t < ms; t += 16) { stepCat(s, 16, CALM, () => 0.9); updateAnim(a, s, 16, false); }
  renderAnim(a, s, "orange", "none");
  return a;
}

describe("catRig", () => {
  it("draws every pose and coat inside the grid, above the floor, with known colours", () => {
    for (const coat of COATS) {
      const table = catColorTable(coat);
      for (const [name, rig] of Object.entries(POSES)) for (const face of [1, -1]) {
        const { mat } = rasterCat({ ...rig, face }, coat, 0, 1, "crown").grid;
        let n = 0;
        mat.forEach((m, k) => {
          if (!m) return;
          n++;
          assert.ok(table[m], `${coat} ${name} material ${m}`);
          const x = k % GRID_W, y = Math.floor(k / GRID_W);
          assert.ok(x > 0 && x < GRID_W - 1 && y > 0, `${coat} ${name} touches the edge`);
          assert.ok(y <= ORIGIN_Y, `${coat} ${name} below the floor`);
        });
        assert.ok(n > 350, `${coat} ${name} too small: ${n}`);
      }
    }
  });

  it("keeps calico patches solid instead of scattering single pixels", () => {
    for (const [name, rig] of Object.entries(POSES)) {
      const { mat } = rasterCat(rig, "calico", 0).grid;
      let total = 0, lonely = 0;
      const patch = (k: number) => mat[k] >= M.a && mat[k] <= M.bS;
      mat.forEach((_, k) => {
        if (!patch(k)) return;
        total++;
        if (![k - 1, k + 1, k - GRID_W, k + GRID_W].some(patch)) lonely++;
      });
      assert.ok(total > 60, `${name}: ${total}`);
      assert.ok(lonely / total < 0.06, `${name}: ${lonely}/${total} isolated`);
    }
  });

  it("moves joints continuously between any two actions", () => {
    const s = createCatSim();
    const a = createCatAnim(s);
    let prev = a.rig, worst = 0;
    const tick = (ms: number) => {
      for (let t = 0; t < ms; t += 16) {
        stepCat(s, 16, CALM, () => 0.9);
        updateAnim(a, s, 16, false);
        for (const j of ["head", "chest", "hip"] as const) worst = Math.max(worst, Math.hypot(a.rig[j].x - prev[j].x, a.rig[j].y - prev[j].y));
        prev = a.rig;
      }
    };
    tick(500); strokeStart(s, "belly"); tick(800);
    s.stroke = null; pokeRoom(s, 160, 90); tick(1_500); pokeRoom(s, 20, 90); tick(2_500);
    assert.ok(worst < 4, `largest single-frame jump: ${worst.toFixed(1)}px`);
  });

  it("plants walking feet without sliding", () => {
    const s = createCatSim();
    const a = createCatAnim(s);
    pokeRoom(s, 10, 90);
    let slide = 0, planted = 0, last: number | null = null;
    for (let t = 0; t < 1_200; t += 16) {
      stepCat(s, 16, CALM, () => 0.9);
      updateAnim(a, s, 16, false);
      if (t < 500) continue;
      const down = a.rig.footNF.y > -0.2;
      const x = s.catX + HALF_W + a.rig.footNF.x * a.rig.face;
      if (down && last !== null) { slide += Math.abs(x - last); planted++; }
      last = down ? x : null;
    }
    assert.ok(planted > 8);
    assert.ok(slide / planted < 0.25, `average slide ${(slide / planted).toFixed(2)}px per frame`);
  });

  it("maps petting zones to the pixels on screen in both directions", () => {
    for (const left of [true, false]) {
      const s = createCatSim();
      s.facingLeft = left;
      const a = settle(s);
      const f = left ? 1 : -1, cx = s.catX + HALF_W;
      assert.equal(hitZone(a, s, cx - 3.5 * f, GROUND_Y - 27), "head");
      assert.equal(hitZone(a, s, cx - 3.5 * f, GROUND_Y - 18), "chin");
      assert.equal(hitZone(a, s, cx - 5 * f, GROUND_Y - 6), "belly");
      assert.equal(hitZone(a, s, cx + 7 * f, GROUND_Y - 12), "back");
      assert.equal(hitZone(a, s, 8, 8), null);
    }
  });

  it("turns the eyes toward the cursor", () => {
    const s = createCatSim();
    moveCursor(s, 10, 70);
    assert.ok(settle(s, 600).rig.gazeX < -0.5);
    moveCursor(s, 185, 70);
    assert.ok(settle(s, 600).rig.gazeX > 0.5);
  });
});
