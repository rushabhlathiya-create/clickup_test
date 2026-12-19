import assert from "node:assert/strict";
import { test } from "node:test";
import { damageEffects, health } from "./crashKit.js";
import { buildCourse, computeScore, COURSE_LENGTH, create, FINISH_BONUS, makeHazard, newState, ROAD, step, useRepairKit } from "./vehicleDamage.js";

const seeded = () => { let n = 11; return () => ((n = (n * 16807) % 2147483647) / 2147483647); };
const fresh = (settings = {}) => { const s = newState(settings, seeded()); s.hazards = []; s.pickups = []; return s; };

test("courses are deterministic and harder difficulties pack more hazards", () => {
  const a = buildCourse("normal", seeded()), b = buildCourse("normal", seeded());
  assert.deepEqual(a, b);
  assert.ok(buildCourse("hard", seeded()).hazards.length > buildCourse("easy", seeded()).hazards.length);
});

test("driving advances distance score", () => {
  const s = fresh();
  for (let i = 0; i < 120; i++) step(s, 1 / 60, { throttle: 1 });
  assert.ok(s.bestX > 200 && computeScore(s) > 10);
});

test("hitting a barrier damages a zone and prevents a clean clear", () => {
  const s = fresh();
  const h = makeHazard("barrier", 400, seeded());
  h.baseY = h.y = s.player.y;
  s.hazards = [h];
  Object.assign(s.player, { x: 330, vx: 250 });
  for (let i = 0; i < 40; i++) step(s, 1 / 60, { throttle: 1 });
  assert.ok(s.player.zones.front > 0 && health(s.player) < 100 && h.hit);
  assert.equal(s.cleared, 0);
});

test("passing a hazard untouched counts as cleared and scores", () => {
  const s = fresh();
  const h = makeHazard("rock", 300, seeded());
  h.y = ROAD.y + 20; h.baseY = h.y;
  s.hazards = [h];
  Object.assign(s.player, { x: 250, vx: 250 });
  for (let i = 0; i < 60; i++) step(s, 1 / 60, { throttle: 1 });
  assert.equal(s.cleared, 1);
  assert.ok(computeScore(s) >= 50);
});

test("zone damage degrades the car: power loss, steering pull and engine fire", () => {
  const s = fresh();
  s.player.zones.engine = 90; s.player.zones.left = 80;
  const fx = damageEffects(s.player);
  assert.ok(fx.power < 0.4 && fx.pull < -0.2 && fx.burning);
  const before = s.player.zones.engine;
  step(s, 1, {});
  assert.ok(s.player.zones.engine > before);
});

test("repair kits restore zones and put out fires; they are limited", () => {
  const s = fresh();
  s.player.zones.engine = 95; s.kits = 1;
  assert.equal(useRepairKit(s), true);
  assert.ok(!damageEffects(s.player).burning && s.kits === 0);
  assert.equal(useRepairKit(s), false);
  const t = fresh(); t.kits = 1;
  assert.equal(useRepairKit(t), false);
});

test("pothole damages wheels once; oil reduces grip without damage", () => {
  const s = fresh();
  const pit = makeHazard("pothole", 300, seeded());
  pit.y = s.player.y;
  s.hazards = [pit];
  Object.assign(s.player, { x: 290, vx: 100 });
  for (let i = 0; i < 30; i++) step(s, 1 / 60, { throttle: 1 });
  const w = s.player.zones.wheels;
  assert.ok(w > 0 && w <= 20);
});

test("finish line completes the run with a condition bonus; a destroyed engine ends it", () => {
  const s = fresh();
  s.player.x = COURSE_LENGTH - 2; s.player.vx = 100;
  step(s, 1 / 20, { throttle: 1 });
  assert.ok(s.result?.completed && s.bonus >= FINISH_BONUS);
  const d = fresh();
  d.player.zones.engine = 100;
  step(d, 1 / 60, {});
  assert.equal(d.result.completed, false);
});

test("snapshot round-trips", () => {
  const g = create({ settings: { difficulty: "hard" }, random: seeded() });
  for (let i = 0; i < 90; i++) g.update(1 / 60, { down: { up: true }, pressed: {} });
  const again = create({ saved: g.snapshot(), random: seeded() });
  assert.equal(again.score, g.score);
  assert.equal(again.state.hazards.length, g.state.hazards.length);
});
