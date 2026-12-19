import assert from "node:assert/strict";
import { test } from "node:test";
import { create, initState, landingScore, planRoute, ringScore, step } from "./flightSimulator.js";
import { createRandom } from "../../platform/random.js";
import { getAircraft, liftCoef, stepFlight, createFlight, createTerrain } from "./flightKit.js";

const idle = { down: {}, pressed: {} };
const make = (settings = {}) => create({ settings, random: createRandom(5) });
const run = (g, seconds, input = idle) => { for (let i = 0; i < seconds * 60 && !g.over; i++) g.update(1 / 60, input); };

test("lift grows with angle of attack, collapses past the stall and gravity pulls an unpowered plane down", () => {
  const ac = getAircraft("light");
  assert.ok(liftCoef(0.2, ac.clMax, ac.aStall) > liftCoef(0.1, ac.clMax, ac.aStall));
  assert.ok(liftCoef(0.5, ac.clMax, ac.aStall) < liftCoef(ac.aStall, ac.clMax, ac.aStall));
  const f = createFlight(ac, { y: 500, speed: 5, pitch: 0.1, gearDown: false });
  stepFlight(f, ac, 0.5, { throttleSet: 0 }, {});
  assert.ok(f.vy < 0, "slow aircraft falls");
  assert.ok(f.stalled);
});

test("the light plane takes off from the runway when rotated at rotation speed", () => {
  const g = make({ aircraft: "light" });
  let airborne = false;
  for (let i = 0; i < 60 * 40 && !airborne; i++) {
    const f = g.state.f;
    const v = Math.hypot(f.vx, f.vy);
    g.update(1 / 60, { down: { right: true, up: v > getAircraft("light").vRot && f.pitch < 0.2 }, pressed: {} });
    airborne = !f.onGround;
  }
  assert.ok(airborne);
  assert.ok(g.state.f.x < g.state.terrainDef.runways[0].x1, "lifts off before the runway ends");
  for (let i = 0; i < 600; i++) g.update(1 / 60, { down: { right: true, up: g.state.f.pitch < 0.2 }, pressed: {} });
  assert.ok(g.state.tookOff && g.score >= 100);
});

test("gate scoring rewards altitude accuracy and speed window", () => {
  const wp = { x: 1000, y: 500, r: 70, lo: 40, hi: 70, status: 0 };
  assert.equal(ringScore(wp, 700, 50), 0);
  assert.ok(ringScore(wp, 500, 50) > ringScore(wp, 540, 50));
  assert.ok(ringScore(wp, 500, 50) > ringScore(wp, 500, 90));
});

test("passing a gate marks it and misses are recorded", () => {
  const ac = getAircraft("light");
  const s = initState({ aircraft: "light" }, createRandom(2));
  const [a, b] = s.wps;
  s.f.onGround = false; s.f.y = a.y; s.f.x = a.x - 0.1; s.f.vx = 50; s.f.vy = 0; s.tookOff = true;
  const env = { terrain: createTerrain(s.terrainDef), wind: 0 };
  const game = { over: null };
  step(s, 1 / 60, {}, ac, env, Math.random, { burst() {}, spawn() {} }, game);
  assert.equal(a.status, 1);
  s.f.y = b.y + 400; s.f.x = b.x - 0.1;
  step(s, 1 / 60, {}, ac, env, Math.random, { burst() {}, spawn() {} }, game);
  assert.equal(b.status, 2);
});

test("a hard landing crashes and ends the flight", () => {
  const g = make({ aircraft: "light" });
  const f = g.state.f;
  Object.assign(f, { onGround: false, airTime: 5, y: 40, vx: 40, vy: -40, pitch: -0.5, x: 3000 });
  g.state.tookOff = true;
  run(g, 10);
  assert.ok(g.over && !g.over.completed);
});

test("landing on the destination runway after enough gates completes the flight", () => {
  const g = make({ aircraft: "light", route: "short" });
  const s = g.state, ac = getAircraft("light");
  s.wps.forEach((w) => { w.status = 1; });
  s.tookOff = true;
  const dest = s.terrainDef.runways[1];
  Object.assign(s.f, { onGround: false, airTime: 5, x: dest.x0 + 150, y: 25, vx: 36, vy: -1, pitch: 0.05, throttle: 0, gearDown: true });
  run(g, 40, { down: { brake: true }, pressed: {} });
  assert.ok(g.over?.completed, g.over?.summary);
  assert.ok(g.score > landingScore(ac, 1, ac.hp) - 1);
});

test("route planning and snapshots are deterministic", () => {
  const ac = getAircraft("airliner");
  assert.deepEqual(planRoute(ac, 6, createRandom(3)), planRoute(ac, 6, createRandom(3)));
  const g = make({ aircraft: "cargo", weather: "windy" });
  run(g, 2, { down: { right: true }, pressed: {} });
  const again = create({ settings: { aircraft: "cargo", weather: "windy" }, saved: g.snapshot(), random: createRandom(1) });
  assert.equal(again.state.f.vx, g.state.f.vx);
  assert.equal(again.hud().length, g.hud().length);
});
