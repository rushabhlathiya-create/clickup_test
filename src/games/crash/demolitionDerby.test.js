import assert from "node:assert/strict";
import { test } from "node:test";
import { health } from "./crashKit.js";
import { aiControls, CX, CY, create, KILL_BONUS, newState, opponents, player, RADIUS, step, WIN_BONUS } from "./demolitionDerby.js";

const rnd = () => 0.5;
const idle = {};

test("opponent count follows settings and everyone starts inside the arena", () => {
  const s = newState({ opponents: 7 }, rnd), t = newState({ opponents: 5 }, rnd);
  assert.equal(opponents(s).length, 7);
  assert.equal(opponents(t).length, 5);
  assert.ok(s.cars.every((c) => Math.hypot(c.x - CX, c.y - CY) < RADIUS));
});

test("AI cars steer toward their target and the player is preferred when similar", () => {
  const s = newState({}, rnd);
  const ai = opponents(s)[0];
  Object.assign(ai, { x: 300, y: 240, h: 0, vx: 0, vy: 0 });
  Object.assign(player(s), { x: 300, y: 340 });
  s.cars.forEach((c) => { if (c !== ai && c !== player(s)) { c.x = 700; c.y = 440; } });
  const c = aiControls(s, ai, 1 / 60);
  assert.equal(ai.ai.target, 0);
  assert.ok(c.steer > 0 && c.throttle > 0);
});

test("AI cars chase and damage the player over time", () => {
  const s = newState({ aggression: "hard", opponents: 5 }, rnd);
  for (let i = 0; i < 60 * 25 && !s.result; i++) step(s, 1 / 60, idle);
  assert.ok(health(player(s)) < 100 || s.result);
});

test("ram damage grows with speed and is worse when hit from behind", () => {
  const hitAt = (speed, victimHeading) => {
    const s = newState({ opponents: 5 }, rnd);
    s.cars.forEach((c, i) => { c.x = 60 + i * 5; c.y = 40; c.ai = c.ai && { ...c.ai, retarget: 99 }; });
    const victim = opponents(s)[0], rammer = player(s);
    Object.assign(victim, { x: 400, y: 240, h: victimHeading, vx: 0, vy: 0 });
    Object.assign(rammer, { x: 350, y: 240, h: 0, vx: speed, vy: 0, w: 0 });
    for (let i = 0; i < 6; i++) { rammer.vx = Math.max(rammer.vx, speed * (i < 2 ? 1 : 0)); step(s, 1 / 60, { throttle: 1 }); }
    return 100 - health(victim);
  };
  assert.ok(hitAt(250, 0) > hitAt(120, 0));
  assert.ok(hitAt(220, 0) > hitAt(220, Math.PI));
});

test("knocking out a rival scores a kill bonus; clearing all wins", () => {
  const s = newState({ opponents: 5 }, rnd);
  const rival = opponents(s)[0];
  rival.lastHitBy = 0;
  rival.zones = { front: 100, rear: 100, left: 100, right: 100, engine: 100, wheels: 100 };
  step(s, 1 / 60, idle);
  assert.ok(rival.wrecked && s.kills === 1 && s.bonus === KILL_BONUS);
  opponents(s).forEach((c) => { c.lastHitBy = 0; c.zones = { ...rival.zones }; });
  step(s, 1 / 60, idle);
  assert.ok(s.result.completed && s.bonus >= KILL_BONUS * 5 + WIN_BONUS);
});

test("losing health to zero ends the run as a loss", () => {
  const s = newState({}, rnd);
  player(s).zones = { front: 100, rear: 100, left: 100, right: 100, engine: 100, wheels: 100 };
  step(s, 1 / 60, idle);
  assert.equal(s.result.completed, false);
});

test("arena wall keeps cars inside and snapshot round-trips", () => {
  const g = create({ settings: { opponents: 6 }, random: rnd });
  player(g.state).vx = 400; player(g.state).h = 0;
  for (let i = 0; i < 180; i++) g.update(1 / 60, { down: { up: true } });
  assert.ok(g.state.cars.every((c) => Math.hypot(c.x - CX, c.y - CY) <= RADIUS + 3));
  const again = create({ saved: g.snapshot(), random: rnd });
  assert.equal(again.state.cars.length, g.state.cars.length);
  assert.equal(again.score, g.score);
});

test("snapshot is compact, keeps opponent count and AI state", () => {
  const g = create({ settings: { opponents: 7, vehicle: "truck" }, random: rnd });
  for (const c of g.state.cars) { c.zones.front = 100; for (let i = 0; i < 30; i++) c.dents.push({ lx: 1.23456, ly: 2.34567, r: 3.45678 }); }
  const snap = JSON.parse(JSON.stringify(g.snapshot()));
  assert.ok(JSON.stringify(snap).length < 20000);
  const again = create({ settings: { opponents: 5, vehicle: "sedan" }, saved: snap, random: rnd });
  assert.equal(again.state.cars.length, 8);
  assert.equal(again.state.cars[0].mass, g.state.cars[0].mass);
  assert.ok(again.state.cars[3].ai);
});

test("empty, garbage and NaN saves do not throw", () => {
  const stub = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
  const nan = { aggression: "x", time: NaN, boost: NaN, cars: Array.from({ length: 6 }, () => ({ x: NaN, z: [NaN], ai: { target: "a", retarget: NaN } })) };
  for (const saved of [{}, { garbage: 1 }, nan, { cars: "no" }, { cars: [1, 2, 3, 4, 5, 6] }, []]) {
    const g = create({ settings: {}, saved, random: rnd });
    g.update(1 / 60, { down: { up: true } });
    g.render(stub);
    g.hud();
    assert.ok(Number.isFinite(g.score));
  }
});
