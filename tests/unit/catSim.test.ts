import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  BELLY_LIMIT_MS, SLEEP_AFTER_MS, catPose, createCatSim, feedCat, flickWand, greetCat, hitZone,
  isEating, moveCursor, moveWand, petOnce, pokeRoom, startTease, stepCat, strokeEnd, strokeMove, strokeStart,
  type CatSim, type SimContext, type SimEvent,
} from "../../src/lib/catSim.ts";

const CALM: SimContext = { mood: 60, hunger: 80, teasing: false };
const TEASE: SimContext = { ...CALM, teasing: true };

function run(s: CatSim, ms: number, ctx = CALM, dt = 16, each?: () => void, rng = () => 0.9): SimEvent[] {
  const out: SimEvent[] = [];
  for (let t = 0; t < ms; t += dt) { each?.(); out.push(...stepCat(s, dt, ctx, rng)); }
  return out;
}
const has = (ev: SimEvent[], type: SimEvent["type"]) => ev.filter((e) => e.type === type).length;

describe("catSim", () => {
  it("moves at the same speed on 60Hz and 144Hz screens", () => {
    const a = createCatSim(); const b = createCatSim();
    pokeRoom(a, 150, 90); pokeRoom(b, 150, 90);
    run(a, 800, CALM, 16); run(b, 800, CALM, 7);
    assert.ok(Math.abs(a.catX - b.catX) < 1.5, `${a.catX} vs ${b.catX}`);
  });

  it("falls asleep only after quiet time with the window open, and greets on reopen", () => {
    const s = createCatSim();
    run(s, SLEEP_AFTER_MS + 6_000);
    assert.equal(s.mode, "sleep");
    assert.equal(greetCat(s, 5_000, 80), "look");
    assert.equal(catPose(s).pose, "lookU");
    run(s, 3_000);
    assert.notEqual(s.mode, "sleep");
  });

  it("plays wake-up, run-over, or begging greetings", () => {
    const s = createCatSim();
    assert.equal(greetCat(s, 30 * 60_000, 80), "wake");
    const seen = new Set<string>();
    run(s, 5_000, CALM, 16, () => seen.add(s.mode));
    for (const m of ["sleep", "peek", "yawn", "stretch", "look_up"]) assert.ok(seen.has(m), m);

    const r = createCatSim();
    assert.equal(greetCat(r, null, 80), "run");
    run(r, 2_000);
    assert.equal(r.catX, 70);

    const h = createCatSim();
    assert.equal(greetCat(h, null, 20), "hungry");
    assert.equal(has(run(h, 2_000, { ...CALM, hunger: 20 }), "beg"), 1);
    assert.equal(h.mode, "beg");
  });

  it("never loses the meal to petting, teasing, or reopening", () => {
    const s = createCatSim();
    feedCat(s);
    run(s, 200);
    petOnce(s); strokeStart(s, "belly"); startTease(s); pokeRoom(s, 150, 90);
    assert.equal(greetCat(s, null, 80), "none");
    assert.ok(isEating(s) && s.bowlFilled);
    const ev = run(s, 5_000, TEASE);
    assert.equal(has(ev, "eat_start"), 1);
    assert.equal(has(ev, "eat_done"), 1);
    assert.equal(s.bowlFilled, false);
  });

  it("maps petting zones on the sitting cat and ignores the wall", () => {
    const s = createCatSim();
    assert.equal(hitZone(s, 92, 64), "head");
    assert.equal(hitZone(s, 92, 73), "chin");
    assert.equal(hitZone(s, 92, 82), "belly");
    assert.equal(hitZone(s, 10, 10), null);
    s.facingLeft = false;
    assert.equal(hitZone(s, 70 + 51 - 22, 64), "head");
  });

  it("swats after too much belly rubbing, but not when the hand is still", () => {
    const still = createCatSim();
    strokeStart(still, "belly");
    assert.equal(has(run(still, 6_000), "swat"), 0);

    const s = createCatSim();
    strokeStart(s, "belly");
    assert.equal(catPose(s).pose, "belly1");
    const ev = run(s, BELLY_LIMIT_MS + 300, CALM, 16, () => strokeMove(s, 95, 82));
    assert.equal(has(ev, "swat"), 1);
    assert.equal(s.stroke, null);
    strokeEnd(s);
    run(s, 2_500);
    assert.equal(s.mode, "idle");
  });

  it("wiggles before pouncing, catches or misses, and waits when the wand is still", () => {
    const s = createCatSim();
    startTease(s);
    s.wandX = 96; s.wandY = 60;
    assert.equal(has(run(s, 20_000, TEASE), "pounce"), 0, "still wand must not trigger pounces");

    flickWand(s);
    const modes: string[] = [];
    const hit = run(s, 2_500, TEASE, 16, () => { if (modes.at(-1) !== s.mode) modes.push(s.mode); });
    assert.deepEqual(hit.filter((e) => e.type === "pounce"), [{ type: "pounce", hit: true }]);
    assert.ok(modes.indexOf("crouch") >= 0 && modes.indexOf("crouch") < modes.indexOf("pounce"));

    run(s, 2_000, TEASE);
    flickWand(s);
    run(s, 400, TEASE);
    assert.equal(s.mode, "crouch");
    const miss = run(s, 2_000, TEASE, 16, () => { if (s.mode === "pounce") moveWand(s, 180, 40); });
    assert.deepEqual(miss.filter((e) => e.type === "pounce")[0], { type: "pounce", hit: false });
  });

  it("follows the cursor with its eyes in either facing direction", () => {
    const s = createCatSim();
    s.t = 100;
    moveCursor(s, 10, 70);
    assert.equal(catPose(s).pose, "lookL");
    moveCursor(s, 180, 70);
    assert.equal(catPose(s).pose, "lookR");
    s.facingLeft = false; // 影格會左右翻轉，所以要取相反的一張
    assert.equal(catPose(s).pose, "lookL");
  });
});
