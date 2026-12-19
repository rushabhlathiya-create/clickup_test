import assert from "node:assert/strict";
import { test } from "node:test";
import { createCar, health, makeBox, toKmh, VEHICLES } from "./crashKit.js";
import { CHALLENGE_BONUS, create, ENVIRONMENTS, makeChallenges, newState, step, updateChallenges } from "./carCrashSimulator.js";

const make = (settings = {}) => create({ settings, random: () => 0.5 });
const idle = { down: {} };

test("player accelerates and different vehicles differ in mass and speed", () => {
  const sports = make({ vehicle: "sports" }), truck = make({ vehicle: "truck" });
  assert.ok(sports.state.player.mass < truck.state.player.mass);
  for (let i = 0; i < 40; i++) { sports.update(1 / 60, { down: { up: true } }); truck.update(1 / 60, { down: { up: true } }); }
  assert.ok(Math.hypot(sports.state.player.vx, sports.state.player.vy) > Math.hypot(truck.state.player.vx, truck.state.player.vy));
});

test("every environment builds with traffic, scenery and 3 challenges", () => {
  for (const key of Object.keys(ENVIRONMENTS)) {
    const s = newState({ environment: key }, ENVIRONMENTS[key]);
    assert.ok(s.npcs.length >= 6 && s.obstacles.length >= 2 && s.challenges.length === 3, key);
  }
});

test("ramming a car damages it, scores points and counts vehicle damage", () => {
  const s = newState({ vehicle: "suv" }, ENVIRONMENTS.industrial);
  s.npcs = [createCar("sedan", 300, 240, 0)];
  s.npcs[0].cruise = 0;
  s.obstacles = [];
  Object.assign(s.player, { x: 250, y: 240, h: 0, vx: 220, vy: 0 });
  for (let i = 0; i < 20; i++) step(s, 1 / 60, { throttle: 1 });
  assert.ok(health(s.npcs[0]) < 100);
  assert.ok(s.impactScore > 0 && s.damageDealt > 0);
});

test("hitting a target fast enough completes the target challenge for a bonus", () => {
  const s = newState({ difficulty: "easy" }, ENVIRONMENTS.intersection);
  s.npcs = []; s.obstacles = [];
  const barrel = s.props[0];
  Object.assign(barrel, { x: 400, y: 100 });
  Object.assign(s.player, { x: 340, y: 100, h: 0, vx: 260, vy: 0 });
  for (let i = 0; i < 15; i++) step(s, 1 / 60, { throttle: 1 });
  const c = s.challenges.find((x) => x.type === "target");
  assert.ok(c.done && s.bonus === CHALLENGE_BONUS);
});

test("pile-up counter only counts car-vs-car crashes between other vehicles", () => {
  const s = newState({}, ENVIRONMENTS.industrial);
  s.obstacles = []; s.props = [];
  s.npcs = [createCar("sedan", 200, 200, 0), createCar("suv", 235, 200, Math.PI)];
  s.npcs.forEach((n) => { n.cruise = 0; });
  s.npcs[0].vx = 150;
  Object.assign(s.player, { x: 600, y: 400 });
  step(s, 1 / 60, {});
  assert.equal(Object.keys(s.pairs).length, 1);
  updateChallenges(s);
  assert.equal(s.challenges[0].progress, 1);
});

test("run ends when the car is wrecked or time runs out, and completes when all challenges are done", () => {
  const wrecked = newState({}, ENVIRONMENTS.highway);
  wrecked.player.zones = { front: 100, rear: 100, left: 100, right: 100, engine: 100, wheels: 100 };
  step(wrecked, 1 / 60, {});
  assert.equal(wrecked.result.completed, false);
  const timeout = newState({}, ENVIRONMENTS.highway);
  timeout.time = 1000;
  step(timeout, 1 / 60, {});
  assert.equal(timeout.result.completed, false);
  const win = newState({}, ENVIRONMENTS.highway);
  win.challenges.forEach((c) => { c.done = true; });
  step(win, 1 / 60, {});
  assert.equal(win.result.completed, true);
});

test("snapshot round-trips and challenge goals scale with difficulty", () => {
  const g = make({ vehicle: "pickup" });
  for (let i = 0; i < 90; i++) g.update(1 / 60, { down: { up: true, right: true } });
  const again = create({ saved: g.snapshot(), random: () => 0.5 });
  assert.ok(Math.abs(again.state.player.x - g.state.player.x) < 0.01);
  assert.equal(again.score, g.score);
  assert.ok(makeChallenges({ pileup: 3, speed: 90, damage: 160 }, "hard")[1].goal > makeChallenges({ pileup: 3, speed: 90, damage: 160 }, "easy")[1].goal);
  assert.ok(makeBox(0, 0, 10, 10).invMass === 0 && idle);
});

test("the target-speed goal is reachable for every vehicle x environment x difficulty", () => {
  for (const vehicle of Object.keys(VEHICLES)) {
    for (const [key, env] of Object.entries(ENVIRONMENTS)) {
      for (const difficulty of ["easy", "normal", "hard"]) {
        const s = newState({ vehicle, difficulty }, env);
        const goal = s.challenges.find((c) => c.type === "target").goal;
        assert.ok(goal >= 1 && goal <= toKmh(VEHICLES[vehicle].top), `${vehicle}/${key}/${difficulty}: ${goal}`);
      }
    }
  }
});

test("cruising traffic wraps around the screen instead of being clamped", () => {
  const s = newState({}, ENVIRONMENTS.highway);
  s.obstacles = []; s.props = [];
  s.npcs = [createCar("sedan", 860, 140, 0)];
  s.npcs[0].cruise = 150; s.npcs[0].vx = 150;
  Object.assign(s.player, { x: 100, y: 400 });
  for (let i = 0; i < 30; i++) step(s, 1 / 60, {});
  assert.ok(s.npcs[0].x < 100, `x=${s.npcs[0].x}`);
});

test("an idle player earns no impact score from traffic crashing into each other", () => {
  const s = newState({}, ENVIRONMENTS.industrial);
  s.obstacles = []; s.props = [];
  s.npcs = [createCar("sedan", 200, 200, 0), createCar("suv", 235, 200, Math.PI)];
  s.npcs.forEach((n) => { n.cruise = 0; });
  s.npcs[0].vx = 150;
  Object.assign(s.player, { x: 600, y: 400 });
  step(s, 1 / 60, {});
  assert.equal(s.impactScore, 0);
});

test("snapshot is compact and round-trips env, vehicle and challenge goals", () => {
  const g = make({ vehicle: "truck", environment: "highway", difficulty: "hard" });
  for (const b of [g.state.player, ...g.state.npcs]) { b.zones.front = 100; for (let i = 0; i < 30; i++) b.dents.push({ lx: 1.234567, ly: 2.345678, r: 3.456789 }); }
  const snap = JSON.parse(JSON.stringify(g.snapshot()));
  assert.ok(JSON.stringify(snap).length < 20000);
  const again = create({ settings: { vehicle: "sedan", environment: "industrial" }, saved: snap, random: () => 0.5 });
  assert.equal(again.state.env, "highway");
  assert.equal(again.state.player.mass, VEHICLES.truck.mass);
  assert.deepEqual(again.state.challenges.map((c) => c.goal), g.state.challenges.map((c) => c.goal));
});

test("empty, garbage and NaN saves do not throw", () => {
  const stub = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
  const nan = { env: "highway", time: NaN, player: { x: NaN, z: "x" }, npcs: [null, 1], challenges: "x", pairs: "no" };
  for (const saved of [{}, { garbage: 1 }, nan, [], 5, { npcs: [{ x: NaN }], props: [{ st: NaN }], result: { completed: "yes" } }]) {
    const g = create({ settings: {}, saved, random: () => 0.5 });
    g.update(1 / 60, { down: { up: true } });
    g.render(stub);
    g.hud();
    assert.ok(Number.isFinite(g.score));
  }
});
