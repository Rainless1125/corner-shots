import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  BELLY, BOW, COAT_COLORS, CROUCH, EAT, GRID_H, GRID_W, LEAP, M, ORIGIN_X, ORIGIN_Y, SCALE, SIT, SLEEP, STAND,
  catColorTable, rasterCat, type CoatId, type Rig,
} from "../../src/lib/catRig.ts";
import { GROUND_Y, createCatAnim, headAt, hitZone, renderAnim, updateAnim } from "../../src/lib/catAnim.ts";
import { HALF_W, createCatSim, feedCat, moveCursor, pokeRoom, stepCat, strokeStart, type CatSim } from "../../src/lib/catSim.ts";
import { BOWL_CX, BOWL_RIM_Y } from "../../src/lib/room.ts";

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
        const { mat } = rasterCat({ ...rig, face }, coat, 0, 1, "crown");
        let n = 0;
        mat.forEach((m, k) => {
          if (!m) return;
          n++;
          assert.ok(table[m], `${coat} ${name} material ${m}`);
          const x = k % GRID_W, y = Math.floor(k / GRID_W);
          assert.ok(x > 0 && x < GRID_W - 1 && y > 0, `${coat} ${name} touches the edge`);
          assert.ok(y < ORIGIN_Y, `${coat} ${name} below the floor`);
        });
        assert.ok(n > 1_200, `${coat} ${name} too small: ${n}`);
      }
    }
  });

  it("does not smear the sleeping face while breathing", () => {
    const eyes = (stretch: number) => {
      const { mat } = rasterCat({ ...SLEEP, stretch }, "white", 0);
      return [...mat.slice((ORIGIN_Y - 24) * GRID_W)].join();
    };
    assert.equal(eyes(1.035), eyes(1));
    assert.equal(eyes(0.965), eyes(1));
  });

  it("keeps calico patches solid instead of scattering single pixels", () => {
    for (const [name, rig] of Object.entries(POSES)) {
      const { mat } = rasterCat(rig, "calico", 0);
      let total = 0, lonely = 0;
      const patch = (k: number) => mat[k] >= M.a && mat[k] <= M.bS;
      mat.forEach((_, k) => {
        if (!patch(k)) return;
        total++;
        if (![k - 1, k + 1, k - GRID_W, k + GRID_W].some(patch)) lonely++;
      });
      assert.ok(total > 240, `${name}: ${total}`);
      assert.ok(lonely / total < 0.06, `${name}: ${lonely}/${total} isolated`);
    }
  });

  it("never makes the head jump when switching between any two actions", () => {
    const s = createCatSim();
    const a = createCatAnim(s);
    let prev = headAt(a.rig), worst = 0, where = "";
    const seen = new Set<string>();
    const tick = (ms: number) => {
      for (let t = 0; t < ms; t += 16) {
        const lift = s.lift, from = a.rig.body;
        stepCat(s, 16, CALM, () => 0.9);
        updateAnim(a, s, 16, false);
        seen.add(a.rig.body);
        const now = headAt(a.rig);
        // 跳躍本身的升降不算
        const d = Math.hypot(now.x - prev.x, now.y + (s.lift - lift) * SCALE - prev.y);
        if (d > worst) { worst = d; where = `${from} -> ${a.rig.body}`; }
        prev = now;
      }
    };
    const force = (mode: CatSim["mode"], ms: number) => { s.mode = mode; s.since = s.t; s.until = s.t + 60_000; tick(ms); };
    const modes = ["idle", "sleep", "pet_belly", "groom", "eat", "stretch", "crouch", "yawn"] as const;
    for (const x of modes) for (const y of modes) { force(x, 500); force(y, 500); }
    tick(100); pokeRoom(s, 160, 90); tick(1_500);
    assert.ok(seen.size >= 7, [...seen].join());
    assert.ok(worst < 10, `largest single-frame jump ${worst.toFixed(1)} cat px at ${where}`);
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
      const x = s.catX + HALF_W + (a.rig.footNF.x / SCALE) * a.rig.face;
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
      assert.equal(hitZone(a, s, cx - 2 * f, GROUND_Y - 27), "head");
      assert.equal(hitZone(a, s, cx - 2 * f, GROUND_Y - 18.5), "chin");
      assert.equal(hitZone(a, s, cx - 1 * f, GROUND_Y - 8), "belly");
      assert.equal(hitZone(a, s, cx + 8 * f, GROUND_Y - 8), "back");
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

  it("reuses one buffer for every frame", () => {
    const s = createCatSim();
    const a = createCatAnim(s);
    const first = renderAnim(a, s, "orange", "none");
    const { mat, part } = first;
    for (let i = 0; i < 20; i++) { stepCat(s, 16, CALM, () => 0.9); updateAnim(a, s, 16, false); renderAnim(a, s, "calico", "bow"); }
    assert.equal(a.grid.mat, mat);
    assert.equal(a.grid.part, part);
  });

  it("puts the mouth over the middle of the bowl while eating", () => {
    const s = createCatSim();
    const a = createCatAnim(s);
    feedCat(s);
    for (let i = 0; i < 3_000 && s.mode !== "eat"; i++) { stepCat(s, 16, CALM, () => 0.9); updateAnim(a, s, 16, false); }
    assert.equal(s.mode, "eat");
    for (let i = 0; i < 60; i++) { stepCat(s, 16, CALM, () => 0.9); updateAnim(a, s, 16, false); }
    const { mat } = renderAnim(a, s, "orange", "none");
    const k = mat.lastIndexOf(M.pink); // 最低的粉紅色是舌頭
    const x = s.catX + HALF_W + ((k % GRID_W) - ORIGIN_X) / SCALE, y = GROUND_Y + (Math.floor(k / GRID_W) - ORIGIN_Y) / SCALE;
    assert.ok(Math.abs(x - BOWL_CX) <= 2, `mouth x ${x}`);
    assert.ok(y > BOWL_RIM_Y, `mouth y ${y}`);
  });
});
