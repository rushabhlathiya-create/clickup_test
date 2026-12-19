import assert from "node:assert/strict";
import { test } from "node:test";
import { applyFailure, checkTargets, create, initState, planRun, scoreLanding, targetBox } from "./planeCrashSimulator.js";
import { createRandom } from "../../platform/random.js";
import { getAircraft, createFlight } from "./flightKit.js";

const noInput = { down: {}, pressed: {} };
const run = (g, seconds, input = noInput) => { for (let i = 0; i < seconds * 60 && !g.over; i++) g.update(1 / 60, input); };
const make = (settings = {}) => create({ settings, random: createRandom(7) });

test("an aircraft with no engine descends under gravity", () => {
  const g = make({ aircraft: "light", failures: "mild" });
  g.state.f.engine = 0; g.state.failures = [];
  const y0 = g.state.f.y;
  run(g, 20);
  assert.ok(g.state.f.y < y0 - 30);
});

test("failures change the damage model", () => {
  const s = initState({ aircraft: "light" }, createRandom(1));
  applyFailure(s, s.f, "wingDamage");
  assert.ok(s.f.liftMul < 1 && s.alert.includes("WING"));
  applyFailure(s, s.f, "gearJam");
  assert.equal(s.f.gearOk, false);
  applyFailure(s, s.f, "engineOut");
  assert.equal(s.f.engine, 0);
});

test("scheduled failures trigger mid-flight and an engine fire can be extinguished", () => {
  const g = make({ aircraft: "airliner", failures: "mild" });
  g.state.failures = [{ at: 1, type: "engineFire", done: false }];
  run(g, 1.5);
  assert.ok(g.state.f.onFire);
  g.update(1 / 60, { down: {}, pressed: { action: true } });
  run(g, 3.2);
  assert.equal(g.state.f.onFire, false);
  assert.equal(g.state.extinguishers, 0);
});

test("diving into terrain crashes and ends the run without survivors", () => {
  const g = make({ aircraft: "light", environment: "ocean" });
  g.state.failures = [];
  g.state.f.pitch = -1; g.state.f.vx = 40; g.state.f.vy = -70; g.state.f.y = 200;
  run(g, 20);
  assert.ok(g.over && g.over.completed === false);
  assert.equal(g.state.survivors, 0);
});

test("a gentle runway landing saves everyone and completes", () => {
  const g = make({ aircraft: "light", environment: "city", failures: "mild" });
  const rw = g.state.terrainDef.runways[0];
  g.state.failures = [];
  const f = g.state.f;
  f.gearDown = true; f.x = rw.x0 + 100; f.y = 30; f.vx = 34; f.vy = -1; f.pitch = 0.05; f.throttle = 0;
  run(g, 40, { down: { brake: true }, pressed: {} });
  assert.ok(g.over, "run should end once stopped");
  assert.equal(g.over.completed, true);
  assert.equal(g.state.survivors, getAircraft("light").pax);
  assert.ok(g.score >= 800);
});

test("landing score drops with structural damage and surface", () => {
  const ac = getAircraft("airliner");
  const good = createFlight(ac, {}); const hurt = createFlight(ac, {}); hurt.hp = ac.hp * 0.4;
  assert.ok(scoreLanding(ac, good, "runway").pts > scoreLanding(ac, hurt, "runway").pts);
  assert.ok(scoreLanding(ac, good, "runway").pts > scoreLanding(ac, good, "ground").pts);
  hurt.crashed = true;
  assert.equal(scoreLanding(ac, hurt, "runway").pts, 0);
});

test("destroy mode awards points for hitting targets, faster hits score more", () => {
  const s = initState({ aircraft: "fighter", objective: "destroy", environment: "city" }, createRandom(3));
  assert.ok(s.targets.length >= 5);
  const t = s.targets[0], b = targetBox(t);
  s.f.x = t.x; s.f.y = b.y1 - 5; s.f.vx = 100; s.f.vy = 0;
  assert.equal(checkTargets(s, s.f, getAircraft("fighter"), null, Math.random), 1);
  const slow = s.points;
  const s2 = initState({ aircraft: "fighter", objective: "destroy", environment: "city" }, createRandom(3));
  const t2 = s2.targets[0]; s2.f.x = t2.x; s2.f.y = targetBox(t2).y1 - 5; s2.f.vx = 280;
  checkTargets(s2, s2.f, getAircraft("fighter"), null, Math.random);
  assert.ok(s2.points > slow);
});

test("plans are deterministic for a seed and snapshot round-trips", () => {
  const a = planRun({ aircraft: "light" }, createRandom(9)), b = planRun({ aircraft: "light" }, createRandom(9));
  assert.deepEqual(a, b);
  const g = make({ aircraft: "cargo" });
  run(g, 3);
  const again = create({ settings: { aircraft: "cargo" }, saved: g.snapshot(), random: createRandom(1) });
  assert.equal(again.state.f.x, g.state.f.x);
  assert.equal(again.score, g.score);
});
