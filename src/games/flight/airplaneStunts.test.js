import assert from "node:assert/strict";
import { test } from "node:test";
import { award, comboMultiplier, courseObject, create, initState, inBridgeDeck, spacingFor, step, trackLoop } from "./airplaneStunts.js";
import { createRandom } from "../../platform/random.js";
import { createTerrain, getAircraft } from "./flightKit.js";

const idle = { down: {}, pressed: {} };
const run = (g, seconds, input = idle) => { for (let i = 0; i < seconds * 60 && !g.over; i++) g.update(1 / 60, input); };
const make = (settings = {}) => create({ settings, random: createRandom(33) });

test("pulling up continuously flies a loop and scores it", () => {
  const g = make({ aircraft: "fighter", scene: "sea" });
  const s = g.state;
  s.nextIdx = 99; // keep the course out of the way
  for (let i = 0; i < 60 * 12 && s.loops === 0 && !g.over; i++) g.update(1 / 60, { down: { up: true, right: true }, pressed: {} });
  assert.equal(s.loops >= 1, true);
  assert.ok(g.score >= 300);
});

test("a barrel roll via the extra key is counted and lifts temporarily drop", () => {
  const g = make({ aircraft: "fighter", scene: "sea" });
  g.state.nextIdx = 99;
  g.update(1 / 60, { down: {}, pressed: { extra: true } });
  const rollingAt = g.state.f.rollTarget;
  assert.ok(rollingAt > 6);
  run(g, 2.5);
  assert.equal(g.state.rolls, 1);
  assert.ok(g.state.points >= 120);
  assert.ok(Math.abs(g.state.f.roll) < 1e-6 || Math.abs(g.state.f.roll - Math.PI * 2) < 1e-6);
});

test("action flips the aircraft inverted and inverted flight pays per second", () => {
  const g = make({ aircraft: "light", scene: "sea" });
  g.state.nextIdx = 99;
  g.update(1 / 60, { down: {}, pressed: { action: true } });
  run(g, 2);
  assert.ok(Math.cos(g.state.f.roll) < -0.99);
  const before = g.state.points;
  run(g, 2);
  assert.ok(g.state.points > before + 40);
});

test("rings extend the combo, the multiplier is capped and combos time out", () => {
  const s = initState({ aircraft: "light" }, createRandom(1));
  for (let i = 0; i < 20; i++) award(s, 100, "x");
  assert.equal(comboMultiplier(s.combo), 5);
  assert.equal(comboMultiplier(0), 1);
  const g = make({ aircraft: "light" });
  g.state.combo = 4; g.state.comboT = 0.01;
  run(g, 0.1);
  assert.equal(g.state.combo, 0);
});

test("flying through a ring scores and a miss resets the combo", () => {
  const ac = getAircraft("light");
  const g = make({ aircraft: "light", scene: "sea" });
  const s = g.state, terrain = createTerrain(s.terrainDef);
  const ring = courseObject(s.seed, 0, terrain, ac);
  Object.assign(s.f, { x: ring.x - 0.2, y: ring.y, vx: 55, vy: 0 });
  s.prevX = s.f.x;
  g.update(1 / 60, idle);
  assert.equal(s.rings, 1);
  s.combo = 3;
  const ring2 = courseObject(s.seed, 1, terrain, ac);
  Object.assign(s.f, { x: ring2.x - 0.2, y: ring2.y + 300, vx: 55, vy: 0 });
  s.prevX = s.f.x;
  g.update(1 / 60, idle);
  assert.equal(s.combo, 0);
});

test("flying under a bridge scores, hitting the deck damages the aircraft", () => {
  const ac = getAircraft("light");
  const s = initState({ aircraft: "light", scene: "sea" }, createRandom(2));
  const terrain = createTerrain(s.terrainDef);
  const b = courseObject(s.seed, 3, terrain, ac);
  assert.equal(b.type, "bridge");
  s.nextIdx = 3;
  const env = { terrain, wind: 0, turbulence: 0 };
  const game = { over: null }, fx = { burst() {}, spawn() {} };
  Object.assign(s.f, { x: b.x - 130, y: b.floor + 30, vx: 50, vy: 0, pitch: 0, throttle: 0.6 });
  s.prevX = s.f.x;
  for (let i = 0; i < 60 * 8 && s.nextIdx === 3; i++) { s.f.y = b.floor + 30; step(s, 1 / 60, {}, ac, env, Math.random, fx, game); }
  assert.equal(s.bridges, 1);
  assert.ok(inBridgeDeck(b, { x: b.x, y: b.deckY }));
  const hit = initState({ aircraft: "light", scene: "sea" }, createRandom(2));
  hit.nextIdx = 3;
  Object.assign(hit.f, { x: b.x - 130, y: b.floor + 30, vx: 50, vy: 0 });
  hit.prevX = hit.f.x;
  const hp = hit.f.hp;
  for (let i = 0; i < 60 * 8 && hit.nextIdx === 3; i++) { hit.f.y = b.deckY; step(hit, 1 / 60, {}, ac, env, Math.random, fx, game); }
  assert.ok(hit.f.hp < hp && hit.bridges === 0);
});

test("crashing ends the run and running out the clock completes it", () => {
  const g = make({ aircraft: "light", scene: "valley" });
  Object.assign(g.state.f, { y: 150, vx: 30, vy: -80, pitch: -1.2 });
  run(g, 20);
  assert.ok(g.over && g.over.completed === false);
  const t = make({ aircraft: "glider", duration: "90" });
  t.state.nextIdx = 99; t.state.timeLeft = 1;
  run(t, 5);
  assert.ok(t.over?.completed, t.over?.summary);
});

test("loop tracking and snapshots behave", () => {
  const s = initState({ aircraft: "light" }, createRandom(4));
  s.f.pitch = 0;
  let done = false;
  for (let k = 1; k <= 130 && !done; k++) { s.f.pitch = ((k * 0.05 + Math.PI) % (Math.PI * 2)) - Math.PI; done = trackLoop(s, 1 / 60); }
  assert.ok(done);
  assert.ok(spacingFor(getAircraft("fighter")) > spacingFor(getAircraft("light")));
  const g = make({ aircraft: "cargo" });
  run(g, 2);
  const again = create({ settings: { aircraft: "cargo" }, saved: g.snapshot(), random: createRandom(1) });
  assert.equal(again.score, g.score);
  assert.equal(again.state.timeLeft, g.state.timeLeft);
});
