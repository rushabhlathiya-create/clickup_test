import assert from "node:assert/strict";
import { test } from "node:test";
import { createRandom } from "../../platform/random.js";
import traffic, { create as createGame } from "./trafficManagement.js";
import {
  CLEAR_TIME, createState, intersectionAt, isGreen, layoutFor, outcomeOf, scoreOf, snapshotOf, spawnCar, step, strikesOf, toggleLight,
  restoreState, TOGGLE_COOLDOWN, buildLayout, STUCK_AFTER, STOP_DIST, CAR_LEN,
} from "./trafficLogic.js";

const quiet = (extra = {}) => createState({ grid: "2x2", traffic: "light", lights: "manual", emergency: false, random: () => 0.99, ...extra });
const none = () => 0.99;
const laneId = (grid, axis, dir, near) => layoutFor(grid).lanes.find((l) => l.axis === axis && l.dir === dir && Math.abs(l.fixed - near) < 20).id;

test("layout has two lanes per road and crossings in travel order", () => {
  const l = buildLayout("3x2");
  assert.equal(l.lanes.length, 2 * (2 + 3));
  for (const lane of l.lanes) assert.deepEqual(lane.crossings.map((c) => c.p), lane.crossings.map((c) => c.p).sort((a, b) => a - b));
});

test("a car stops at a red light and goes once it turns green", () => {
  const s = quiet();
  const l = layoutFor("2x2");
  s.light[0][0].green = "V"; // red for the eastbound lane
  s.spawnIn.fill(1e9);
  const id = laneId("2x2", "H", 1, l.ys[0]);
  const car = spawnCar(s, id);
  for (let i = 0; i < 60 * 10; i++) step(s, 1 / 60, none);
  const stopLine = l.xs[0] - STOP_DIST;
  assert.ok(car.p + CAR_LEN / 2 <= stopLine + 3, `car front at ${car.p + CAR_LEN / 2}`);
  assert.ok(car.v < 1);
  s.light[0][0].green = "H";
  for (let i = 0; i < 60 * 6; i++) step(s, 1 / 60, none);
  assert.ok(car.p > l.xs[0] + 20);
});

test("toggling respects the cooldown and the all-red clearing time", () => {
  const s = quiet();
  s.t = 5;
  const before = s.light[0][0].green;
  assert.equal(toggleLight(s, 0, 0), true);
  assert.notEqual(s.light[0][0].green, before);
  assert.equal(toggleLight(s, 0, 0), false);
  const axis = s.light[0][0].green;
  assert.equal(isGreen(s.light[0][0], axis, s.t + CLEAR_TIME / 2), false);
  assert.equal(isGreen(s.light[0][0], axis, s.t + CLEAR_TIME + 0.01), true);
  s.t += TOGGLE_COOLDOWN + 0.1;
  assert.equal(toggleLight(s, 0, 0), true);
});

test("cars of crossing roads that meet in the box crash and are removed later", () => {
  const s = quiet();
  const l = layoutFor("2x2");
  s.spawnIn.fill(1e9);
  const east = spawnCar(s, laneId("2x2", "H", 1, l.ys[0]));
  const south = spawnCar(s, laneId("2x2", "V", 1, l.xs[0]));
  east.p = l.xs[0]; // both in the middle of intersection (0,0)
  south.p = l.ys[0];
  step(s, 1 / 60, none);
  assert.equal(s.accidents, 1);
  assert.ok(east.crashed && south.crashed);
  for (let i = 0; i < 60 * 8; i++) step(s, 1 / 60, none);
  assert.equal(s.cars.length, 0);
});

test("queued cars spill back, never overlap and do not block the box", () => {
  const s = quiet();
  const l = layoutFor("2x2");
  s.spawnIn.fill(1e9);
  s.light[0][1].green = "V"; // eastbound red at the second intersection
  s.light[0][0].green = "H";
  const id = laneId("2x2", "H", 1, l.ys[0]);
  for (let i = 0; i < 60 * 40; i++) {
    if (i % 40 === 0) spawnCar(s, id);
    step(s, 1 / 60, none);
  }
  const cars = s.cars.filter((c) => c.lane === id).sort((a, b) => b.p - a.p);
  assert.ok(cars.length > 4);
  for (let k = 1; k < cars.length; k++) assert.ok(cars[k - 1].p - cars[k].p >= CAR_LEN - 0.01);
  assert.equal(s.accidents, 0);
  // Nobody parks inside the first box while the road beyond is jammed.
  const parkedInBox = cars.filter((c) => c.v < 1 && Math.abs(c.p - l.xs[0]) < 14);
  assert.equal(parkedInBox.length, 0);
});

test("an ambulance waiting too long at a red counts as a delay strike", () => {
  const s = quiet({ emergency: true });
  const l = layoutFor("2x2");
  s.spawnIn.fill(1e9);
  s.nextEv = 1e9;
  s.light[0][0].green = "V";
  const ev = spawnCar(s, laneId("2x2", "H", 1, l.ys[0]), true);
  for (let i = 0; i < 60 * 20; i++) step(s, 1 / 60, none);
  assert.equal(s.evDelayed, 1);
  assert.ok(ev.delayed);
  assert.equal(strikesOf(s), 1);
});

test("an ambulance given a green light is served and scores", () => {
  const s = quiet({ emergency: true });
  const l = layoutFor("2x2");
  s.spawnIn.fill(1e9);
  s.nextEv = 1e9;
  s.light[0][0].green = "H";
  s.light[0][1].green = "H";
  spawnCar(s, laneId("2x2", "H", 1, l.ys[0]), true);
  for (let i = 0; i < 60 * 14; i++) step(s, 1 / 60, none);
  assert.equal(s.evServed, 1);
  assert.equal(s.exited, 1);
  assert.equal(scoreOf(s), 10 + 50);
});

test("run ends with completed=true when time is up and false on gridlock or too many incidents", () => {
  const s = quiet({ duration: 30 });
  assert.equal(outcomeOf(s), null);
  s.t = 30;
  assert.equal(outcomeOf(s).completed, true);
  const crashed = quiet();
  crashed.accidents = 3;
  assert.equal(outcomeOf(crashed), null); // light traffic allows 5 strikes
  crashed.accidents = 5;
  assert.equal(outcomeOf(crashed).completed, false);
  const jam = createState({ grid: "2x2", traffic: "heavy", lights: "manual", emergency: false });
  jam.spawnIn.fill(1e9);
  const id = laneId("2x2", "H", 1, layoutFor("2x2").ys[0]);
  for (let i = 0; i < 7; i++) { const c = spawnCar(jam, id); c.p = 100 + i * 40; c.wait = STUCK_AFTER + 1; }
  assert.match(outcomeOf(jam).summary, /Gridlock/);
});

test("score rewards throughput and punishes waiting and crashes", () => {
  const s = quiet();
  s.exited = 30;
  assert.equal(scoreOf(s), 300);
  s.totalWait = 100;
  assert.equal(scoreOf(s), 280);
  s.accidents = 1;
  assert.equal(scoreOf(s), 180);
  s.accidents = 50;
  assert.equal(scoreOf(s), 0);
});

test("the same seed gives the same run and snapshots round-trip", () => {
  const run = () => {
    const rnd = createRandom(11);
    const s = createState({ grid: "3x2", traffic: "normal", lights: "assist", random: rnd });
    for (let i = 0; i < 60 * 20; i++) step(s, 1 / 60, rnd);
    return s;
  };
  const a = run(), b = run();
  assert.deepEqual(a, b);
  assert.deepEqual(JSON.parse(JSON.stringify(snapshotOf(a))), a);
  const g = createGame({ settings: { grid: "3x2" }, saved: snapshotOf(a), random: createRandom(1) });
  assert.equal(g.state.exited, a.exited);
});

test("clicking an intersection toggles it and keyboard selection works", () => {
  const g = createGame({ settings: { grid: "2x2", lights: "manual", emergency: false }, random: createRandom(2) });
  const l = layoutFor("2x2");
  g.state.t = 5;
  const before = g.state.light[1][1].green;
  const input = (extra = {}) => ({ pointer: { x: l.xs[1], y: l.ys[1], down: false, clicked: !!extra.click, inside: true }, pressed: extra.pressed ?? {}, down: {} });
  g.update(1 / 60, input({ click: true }));
  assert.notEqual(g.state.light[1][1].green, before);
  assert.deepEqual(g.state.selected, [1, 1]);
  g.update(1 / 60, input({ pressed: { left: true } }));
  assert.deepEqual(g.state.selected, [1, 0]);
  assert.deepEqual(intersectionAt("2x2", 1, 1), null);
  assert.equal(typeof traffic.create, "function");
});

test("manual-flip strategy survives a normal 90 second shift", () => {
  const rnd = createRandom(3);
  const s = createState({ grid: "3x2", traffic: "normal", lights: "manual", duration: 90, random: rnd });
  let last = 0, out = null;
  while (!(out = outcomeOf(s))) {
    if (s.t - last >= 6) { last = s.t; for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) toggleLight(s, i, j); }
    step(s, 1 / 60, rnd);
  }
  assert.equal(out.completed, true, out.summary);
  assert.ok(scoreOf(s) > 1000);
});

test("restoreState rejects garbage and partial saves; the game falls back to a fresh state", () => {
  const good = snapshotOf(createState({ grid: "3x2", random: createRandom(3) }));
  assert.ok(restoreState(good));
  for (const g of [null, 1, "x", [], {}, { t: 0 }]) assert.equal(restoreState(g), null);
  const car = { id: 1, lane: 0, p: 5, v: 3, wait: 0, wreck: 0 };
  assert.ok(restoreState({ ...good, cars: [car] }));
  for (const bad of [{ grid: "9x9" }, { light: [[]] }, { spawnIn: [1] }, { spawnIn: good.spawnIn.map(() => NaN) }, { selected: [9, 9] }, { duration: 5 }, { duration: 1e6 }, { t: NaN },
    { cars: [{ ...car, lane: 999 }] }, { cars: [{ ...car, lane: 0.5 }] }, { cars: [{ ...car, p: NaN }] }, { cars: [{ ...car, v: "1" }] }]) {
    assert.equal(restoreState({ ...good, ...bad }), null, JSON.stringify(bad));
  }
  for (const g of [{ t: 5 }, { ...good, grid: "nope" }]) {
    const game = createGame({ saved: g, settings: { grid: "2x2" }, random: createRandom(1) });
    assert.doesNotThrow(() => game.update(1 / 60, { pointer: { x: 0, y: 0, clicked: false }, pressed: {}, down: {} }));
  }
});
