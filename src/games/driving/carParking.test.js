import assert from "node:assert/strict";
import { test } from "node:test";
import { alignmentError, ALL_CLEAR_BONUS, clearance, create, createState, DIFFICULTY, hitsObstacle, isParked, LEVEL_COUNT, levelDef, levelScore, step, VEHICLES } from "./carParking.js";

const make = (settings = {}) => create({ settings });
const run = (g, frames, down) => { for (let i = 0; i < frames && !g.over; i++) g.update(1 / 60, { down }); };
const placeInBay = (g, v) => {
  const def = levelDef(g.state.levelIndex, v);
  Object.assign(g.state.car, { x: def.bay.cx, y: def.bay.cy, angle: def.bay.angle, speed: 0, steer: 0 });
};

test("every level for every vehicle is collision-free at the start and parkable in its bay", () => {
  for (const [name, v] of Object.entries(VEHICLES)) {
    for (let i = 0; i < LEVEL_COUNT; i++) {
      const def = levelDef(i, v);
      assert.ok(!hitsObstacle(def.start, v, def.obstacles), `${name} start L${i + 1}`);
      const perfect = { x: def.bay.cx, y: def.bay.cy, angle: def.bay.angle };
      assert.ok(!hitsObstacle(perfect, v, def.obstacles), `${name} bay L${i + 1} blocked`);
      assert.ok(isParked(perfect, v, def.bay, DIFFICULTY.hard.angleTol), `${name} bay L${i + 1}`);
      assert.ok(isParked({ ...perfect, angle: perfect.angle + Math.PI }, v, def.bay, 0.1), "either direction is fine");
    }
  }
});

test("steering only turns the car while it is moving, and reverse works", () => {
  const g = make();
  const a0 = g.state.car.angle;
  run(g, 30, { left: true });
  assert.equal(g.state.car.angle, a0);
  run(g, 60, { up: true, left: true });
  assert.ok(g.state.car.angle < a0 && g.state.car.speed > 20);
  g.state.car.speed = 0;
  const x0 = g.state.car.x;
  run(g, 40, { down: true });
  assert.ok(g.state.car.speed < 0 && g.state.car.x < x0);
});

test("handbrake stops the car quickly", () => {
  const g = make();
  g.state.car.speed = 100;
  run(g, 30, { brake: true });
  assert.ok(Math.abs(g.state.car.speed) < 5);
});

test("hitting an obstacle bounces the car back, counts a hit and eventually fails the run", () => {
  const g = make({ difficulty: "hard" });
  const v = VEHICLES.compact;
  Object.assign(g.state.car, { x: 40, y: 240, angle: Math.PI, speed: 100 });
  run(g, 20, { up: true });
  assert.ok(g.state.hits >= 1);
  assert.ok(!hitsObstacle(g.state.car, v, levelDef(0, v).obstacles));
  for (let i = 0; i < 12 && !g.over; i++) { g.state.car.speed = 100; g.state.hitCool = 0; run(g, 5, { up: true }); }
  assert.ok(g.over && !g.over.completed);
});

test("parking and holding still scores the level, then advances to the next", () => {
  const g = make();
  placeInBay(g, VEHICLES.compact);
  run(g, 60, {});
  assert.equal(g.state.cleared, 1);
  assert.ok(g.score > 400 && g.score <= 740);
  run(g, 120, {});
  assert.equal(g.level, 2);
  assert.equal(g.state.car.speed, 0);
});

test("moving too fast or parking crooked does not count", () => {
  const g = make();
  placeInBay(g, VEHICLES.compact);
  g.state.car.angle += 0.6;
  run(g, 90, {});
  assert.equal(g.state.cleared, 0);
  assert.ok(alignmentError(g.state.car.angle, levelDef(0, VEHICLES.compact).bay.angle) > 0.5);
});

test("timeout ends the run and clearing all levels completes it with a bonus", () => {
  const t = make();
  t.state.timeLeft = 0.01;
  run(t, 2, {});
  assert.ok(t.over && !t.over.completed);
  const g = make();
  for (let i = 0; i < LEVEL_COUNT; i++) {
    placeInBay(g, VEHICLES.compact);
    run(g, 60, {});
    run(g, 120, {});
  }
  assert.ok(g.over && g.over.completed);
  assert.ok(g.score >= ALL_CLEAR_BONUS + LEVEL_COUNT * 400);
  assert.ok(levelScore(60, 0, 0.2, 0) <= 740);
});

test("parking sensors report clearance and snapshots round-trip", () => {
  const v = VEHICLES.compact;
  const def = levelDef(0, v);
  assert.ok(clearance({ ...def.start, x: 400, y: 240 }, v, def.obstacles) > 20);
  assert.ok(clearance({ ...def.start, x: 20, y: 240 }, v, def.obstacles) < 15);
  const g = make();
  run(g, 90, { up: true, right: true });
  const again = create({ settings: {}, saved: g.snapshot() });
  assert.deepEqual(again.state, g.state);
  assert.equal(createState(v, DIFFICULTY.normal).levelIndex, 0);
  step(again.state, 1 / 60, {}, v, DIFFICULTY.normal, { over: null });
});

test("a restored run keeps the saved vehicle and difficulty instead of the live settings", () => {
  const g = create({ settings: { vehicle: "van", difficulty: "hard" } });
  run(g, 20, { up: true });
  const snap = JSON.parse(JSON.stringify(g.snapshot()));
  assert.equal(snap.vehicle, "van");
  assert.equal(snap.difficulty, "hard");
  const again = create({ settings: { vehicle: "compact", difficulty: "easy" }, saved: snap });
  assert.equal(again.state.vehicle, "van");
  assert.equal(again.state.difficulty, "hard");
  assert.equal(again.hud()[1].value, `${snap.hits}/${DIFFICULTY.hard.maxHits}`);
});

test("empty, garbage and NaN saves do not throw", () => {
  const stub = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
  const nan = { vehicle: "x", levelIndex: 99, car: { x: NaN, y: "a" }, timeLeft: NaN, hits: NaN, levelScores: "no", banner: 1e9 };
  for (const saved of [{}, { garbage: 1 }, nan, { car: 5, levelIndex: -3 }, [], 4]) {
    const g = create({ settings: {}, saved });
    run(g, 3, { up: true });
    g.render(stub);
    g.hud();
    assert.ok(Number.isFinite(g.score) && Number.isFinite(g.state.timeLeft) && g.state.car && Number.isFinite(g.state.car.x));
  }
});
