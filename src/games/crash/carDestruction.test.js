import assert from "node:assert/strict";
import { test } from "node:test";
import { health } from "./crashKit.js";
import { BUCKET_CAPACITY, comboMultiplier, create, makeTarget, newState, placeTargets, step, WRECK_BONUS } from "./carDestruction.js";

const seeded = () => { let n = 7; return () => ((n = (n * 16807) % 2147483647) / 2147483647); };

function duel(speed = 260) {
  const s = newState({ vehicle: "pickup" }, seeded());
  s.targets = [makeTarget("car", 300, 240, 0, "#fff")];
  Object.assign(s.player, { x: 240, y: 240, h: 0, vx: speed, vy: 0 });
  return s;
}

test("settings drive the arena: density, time limit, vehicle and immortality", () => {
  const few = newState({ density: "few", timeLimit: 60, vehicle: "truck", immortal: true }, seeded());
  const many = newState({ density: "many" }, seeded());
  assert.ok(many.targets.length > few.targets.length);
  assert.equal(few.limit, 60);
  assert.equal(few.player.mass, 42);
  assert.equal(few.immortal, true);
});

test("targets are spaced out and away from the player spawn", () => {
  const spots = placeTargets(12, seeded());
  assert.equal(spots.length, 12);
  assert.ok(spots.every((p) => Math.hypot(p.x - 120, p.y - 240) > 60));
});

test("ramming a car deals damage, scores points and knocks off parts", () => {
  const s = duel();
  for (let i = 0; i < 40; i++) step(s, 1 / 60, { throttle: 1 }, seeded());
  const t = s.targets[0];
  assert.ok(health(t) < 100 && s.damageDealt > 0 && s.points > 0);
  assert.ok(t.parts.some((p) => p.gone) && s.debris.length > 0);
});

test("combo multiplier grows with chained hits and resets after the window", () => {
  assert.equal(comboMultiplier(0), 1);
  assert.equal(comboMultiplier(6), 3);
  assert.equal(comboMultiplier(100), 5);
  const s = duel();
  for (let i = 0; i < 30; i++) step(s, 1 / 60, { throttle: 1 }, seeded());
  assert.ok(s.chain > 0);
  s.player.vx = 0; s.player.x = 700; s.player.y = 400;
  for (let i = 0; i < 150; i++) step(s, 1 / 60, {}, seeded());
  assert.equal(s.chain, 0);
});

test("wrecking everything wins with a time bonus; timeout and own wreck lose", () => {
  const s = duel();
  s.targets[0].zones = { front: 100, rear: 100, left: 100, right: 100, engine: 100, wheels: 100 };
  step(s, 1 / 60, { throttle: 1 }, seeded());
  assert.ok(s.result?.completed);
  assert.ok(s.bonus >= WRECK_BONUS + 100);
  const late = duel(0); late.time = late.limit;
  step(late, 1 / 60, {}, seeded());
  assert.equal(late.result.completed, false);
  const dead = duel(0); dead.player.zones = { front: 100, rear: 100, left: 100, right: 100, engine: 100, wheels: 100 };
  step(dead, 1 / 60, {}, seeded());
  assert.equal(dead.result.completed, false);
});

test("point income is capped by the token bucket", () => {
  const s = duel();
  s.bucket = 10;
  for (let i = 0; i < 3; i++) step(s, 1 / 60, { throttle: 1 }, seeded());
  assert.ok(s.points <= 10 + 1000 * 3 / 60 + 1 && BUCKET_CAPACITY >= s.bucket);
});

test("snapshot round-trips", () => {
  const g = create({ settings: { density: "few" }, random: seeded() });
  for (let i = 0; i < 60; i++) g.update(1 / 60, { down: { up: true } });
  const again = create({ saved: g.snapshot(), random: seeded() });
  assert.equal(again.score, g.score);
  assert.equal(again.state.targets.length, g.state.targets.length);
});

test("score is an integer even with fractional points", () => {
  const g = create({ settings: {}, random: seeded() });
  g.state.points = 12.4; g.state.bonus = 50;
  assert.ok(Number.isInteger(g.score));
});

test("snapshot of a fully damaged 'many' arena stays well under the 24,000 char progress limit", () => {
  const g = create({ settings: { density: "many", vehicle: "truck" }, random: seeded() });
  for (const t of [g.state.player, ...g.state.targets]) {
    t.zones = { front: 100, rear: 100, left: 100, right: 100, engine: 100, wheels: 100 };
    for (let i = 0; i < 40; i++) t.dents.push({ lx: 1.23456789, ly: -2.3456789, r: 4.56789 });
    for (const p of t.parts ?? []) p.gone = true;
    t.vx = 123.456789123; t.vy = -98.7654321;
  }
  g.state.debris = Array.from({ length: 40 }, () => ({ x: 1.123456, y: 2.123456 }));
  assert.ok(JSON.stringify(g.snapshot()).length < 20000);
  const again = create({ saved: JSON.parse(JSON.stringify(g.snapshot())), random: seeded() });
  assert.equal(again.state.targets.length, g.state.targets.length);
  assert.equal(again.state.wrecks, again.state.targets.filter((t) => t.wrecked).length);
});

test("hostile or partial saves never throw", () => {
  const stub = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
  const nan = { time: NaN, player: { x: NaN, z: "x" }, targets: [{ k: "car", x: "a" }, null], bucket: Infinity };
  for (const saved of [{}, { garbage: 1 }, nan, { targets: "no", player: 5 }, [], 7, { vehicle: "nope", targets: [{ k: "car", z: [NaN, 1, 2, 3, 4, 5] }] }]) {
    const g = create({ settings: {}, saved, random: seeded() });
    g.update(1 / 60, { down: { up: true } });
    g.render(stub);
    g.hud();
    assert.ok(Number.isFinite(g.score));
  }
});
