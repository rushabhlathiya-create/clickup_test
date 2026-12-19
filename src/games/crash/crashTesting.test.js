import assert from "node:assert/strict";
import { test } from "node:test";
import { runCrashTest, TEST_VEHICLES } from "./crashPhysics.js";
import { adjust, APPROACH_TIME, create, launch, newState, PASS_RATING, REPLAY_TIME, seriesSummary, step } from "./crashTesting.js";

const press = (name) => ({ pressed: { [name]: true }, down: { [name]: true } });
const none = { pressed: {}, down: {} };
const runToResult = (s) => { for (let i = 0; i < 60 * (APPROACH_TIME + REPLAY_TIME + 0.2); i++) step(s, 1 / 60, none); };

test("higher impact speed means deeper crush, higher deceleration and a worse rating", () => {
  const slow = runCrashTest({ speedKmh: 30 }), mid = runCrashTest({ speedKmh: 56 }), fast = runCrashTest({ speedKmh: 90 });
  assert.ok(slow.crush < mid.crush && mid.crush < fast.crush);
  assert.ok(slow.peakG <= fast.peakG);
  assert.ok(slow.rating > mid.rating && mid.rating > fast.rating);
});

test("restraints matter: no seatbelt or airbag raises dummy injury", () => {
  const full = runCrashTest({}), noBelt = runCrashTest({ seatbelt: false }), noBag = runCrashTest({ airbag: false });
  assert.ok(noBelt.rating < full.rating && noBag.rating < full.rating);
  assert.ok(noBelt.chestG > full.chestG);
});

test("barriers differ: a pole intrudes more than a full-width wall, side impact has little crush room", () => {
  const wall = runCrashTest({ barrier: "wall", speedKmh: 56 }), pole = runCrashTest({ barrier: "pole", speedKmh: 56 });
  assert.ok(pole.crush > wall.crush && pole.rating < wall.rating);
  const side = runCrashTest({ barrier: "side", speedKmh: 56 });
  assert.ok(side.crushLimit < wall.crushLimit);
});

test("heavy vehicles with long crumple zones fare better than light ones at the same speed", () => {
  assert.ok(TEST_VEHICLES.truck.mass > TEST_VEHICLES.sports.mass);
  assert.ok(runCrashTest({ vehicle: "truck", speedKmh: 60 }).rating > runCrashTest({ vehicle: "sports", speedKmh: 60 }).rating);
});

test("setup menu adjusts vehicle, barrier and speed within limits and settings seed defaults", () => {
  const s = newState({ vehicle: "suv", barrier: "pole", speed: 80, series: 5, airbag: false });
  assert.equal(s.config.vehicle, "suv"); assert.equal(s.config.speedKmh, 80); assert.equal(s.total, 5); assert.equal(s.config.airbag, false);
  s.cursor = 2;
  for (let i = 0; i < 20; i++) adjust(s, 1);
  assert.equal(s.config.speedKmh, 120);
  s.cursor = 0; adjust(s, 1);
  assert.notEqual(s.config.vehicle, "suv");
});

test("a test run plays, scores points and the series finishes with pass or fail", () => {
  const s = newState({ series: 2, speed: 55 });
  step(s, 1 / 60, press("action"));
  assert.equal(s.phase, "run");
  runToResult(s);
  assert.equal(s.phase, "result");
  assert.equal(s.points, s.tests[0].points);
  assert.ok(s.points > 0);
  step(s, 1 / 60, press("action"));
  assert.equal(s.phase, "setup");
  launch(s); runToResult(s);
  step(s, 1 / 60, press("action"));
  assert.ok(s.result);
  assert.equal(s.result.completed, seriesSummary(s.tests).passed);
});

test("series needs both a passing rating and meaningful speeds", () => {
  const good = runCrashTest({ vehicle: "truck", speedKmh: 50 }), slow = runCrashTest({ speedKmh: 20 });
  assert.ok(seriesSummary([good, good]).passed);
  assert.ok(slow.rating >= PASS_RATING && !seriesSummary([slow, slow]).passed);
  assert.ok(!seriesSummary([runCrashTest({ speedKmh: 110 })]).passed);
});

test("snapshot round-trips and mid-run snapshots resume at setup", () => {
  const g = create({ settings: { series: 3 } });
  g.update(1 / 60, press("action"));
  g.update(1 / 60, none);
  const saved = g.snapshot();
  assert.equal(saved.phase, "setup");
  const again = create({ saved });
  assert.deepEqual(again.state.config, g.state.config);
});

test("a finished test round-trips through the compact snapshot", () => {
  const g = create({ settings: { series: 3 } });
  g.update(1 / 60, press("action"));
  for (let i = 0; i < 60 * (APPROACH_TIME + REPLAY_TIME + 0.2); i++) g.update(1 / 60, none);
  assert.equal(g.state.phase, "result");
  const snap = JSON.parse(JSON.stringify(g.snapshot()));
  assert.ok(JSON.stringify(snap).length < 20000);
  const again = create({ saved: snap });
  assert.equal(again.state.phase, "result");
  assert.equal(again.state.tests.length, 1);
  assert.equal(again.score, g.score);
});

test("empty, garbage and NaN saves do not throw", () => {
  const stub = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
  const nan = { phase: "result", cursor: NaN, total: NaN, config: { vehicle: 5, speedKmh: NaN }, tests: [{ vehicle: "x", speedKmh: NaN }, null, 7], current: { profile: null } };
  for (const saved of [{}, { garbage: 1 }, nan, { phase: "run", tests: "x" }, { phase: "result" }, [], 3]) {
    const g = create({ settings: {}, saved });
    g.update(1 / 60, none);
    g.update(1 / 60, press("action"));
    g.render(stub);
    g.hud();
    assert.ok(Number.isFinite(g.score));
  }
});
