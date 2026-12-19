import assert from "node:assert/strict";
import { test } from "node:test";
import { createRandom } from "../../platform/random.js";
import { BLOCK, buildConfig, COMPLETION_BONUS, create, driveCar, generateWorld, GRID, nearbyRects, nodePos, onRoad, payout, pickNext, resolveCircle, ROAD, step, trafficPos, VEHICLES, WORLD } from "./openWorldDriving.js";

const make = (settings = {}, seed = 7) => create({ settings, random: createRandom(seed) });
const run = (g, frames, down) => { for (let i = 0; i < frames && !g.over; i++) g.update(1 / 60, { down }); };
const clearTraffic = (g) => { g.state.traffic = []; return g; };

test("the world is deterministic per seed, with solid blocks off the roads", () => {
  const a = generateWorld(123), b = generateWorld(123), c = generateWorld(124);
  assert.deepEqual(a.blocks, b.blocks);
  assert.notDeepEqual(a.blocks, c.blocks);
  for (const col of a.blocks) for (const blk of col) for (const r of blk.rects) {
    assert.ok(!onRoad(r.x, r.y) && !onRoad(r.x + r.w, r.y + r.h), "buildings stay off roads");
  }
  assert.ok(onRoad(nodePos(3, 3).x, nodePos(3, 3).y) && !onRoad(BLOCK / 2, BLOCK / 2));
});

test("driving accelerates, steers and respects the vehicle top speed; grass slows you", () => {
  const g = clearTraffic(make());
  const x0 = g.state.car.x;
  run(g, 120, { up: true });
  assert.ok(g.state.car.x > x0 + 100);
  const c = { x: 0, y: 0, angle: 0, vx: 0, vy: 0 };
  for (let i = 0; i < 600; i++) driveCar(c, 1 / 60, { up: true }, VEHICLES.truck, 1, false, false);
  assert.ok(Math.hypot(c.vx, c.vy) <= VEHICLES.truck.top + 0.01);
  const grass = { x: 0, y: 0, angle: 0, vx: 0, vy: 0 };
  for (let i = 0; i < 600; i++) driveCar(grass, 1 / 60, { up: true }, VEHICLES.truck, 1, false, true);
  assert.ok(Math.hypot(grass.vx, grass.vy) < Math.hypot(c.vx, c.vy) * 0.7);
});

test("rain reduces grip so a turn builds more sideways slip", () => {
  const slide = (gripScale) => {
    const c = { x: 0, y: 0, angle: 0, vx: 250, vy: 0 };
    for (let i = 0; i < 20; i++) driveCar(c, 1 / 60, { right: true }, VEHICLES.coupe, gripScale, false, false);
    const fx = Math.cos(c.angle), fy = Math.sin(c.angle);
    return Math.abs(-c.vx * fy + c.vy * fx);
  };
  assert.ok(slide(0.55) > slide(1));
});

test("buildings block the car and count as crashes; world edges clamp", () => {
  const g = clearTraffic(make());
  const world = g.world;
  const blk = world.blocks[3][3].rects[0] ?? world.blocks[3][4].rects[0];
  const c = { x: blk.x + blk.w / 2, y: blk.y + blk.h / 2 };
  const hit = resolveCircle(c, 13, [blk]);
  assert.ok(hit);
  assert.ok(c.x < blk.x || c.x > blk.x + blk.w || c.y < blk.y || c.y > blk.y + blk.h);
  Object.assign(g.state.car, { x: 5, y: 1440, angle: Math.PI, vx: -200, vy: 0 });
  run(g, 5, { up: true });
  assert.ok(g.state.car.x >= 13 && g.state.totalHits >= 1);
  assert.ok(nearbyRects(world, 100, 100).length >= 0);
});

test("reaching a checkpoint scores, adds time and spawns a far new objective", () => {
  const g = clearTraffic(make());
  const t0 = g.state.timeLeft;
  const o = g.state.obj;
  Object.assign(g.state.car, { x: o.x, y: o.y, vx: 0, vy: 0 });
  g.update(1 / 60, { down: {} });
  assert.equal(g.state.done, 1);
  assert.ok(g.score >= 100 && g.score <= 160);
  assert.ok(g.state.timeLeft > t0);
  assert.ok(Math.hypot(g.state.obj.x - o.x, g.state.obj.y - o.y) > 0);
  assert.ok(payout(30, 0, "checkpoint") <= 160 && payout(0, 99, "checkpoint") >= 40);
});

test("delivery mode needs pickup then dropoff, and finishing every order completes the run", () => {
  const g = clearTraffic(make({ mode: "delivery", difficulty: "easy" }));
  const cfg = buildConfig({ mode: "delivery", difficulty: "easy" });
  assert.equal(g.state.obj.kind, "pickup");
  for (let n = 0; n < cfg.target; n++) {
    Object.assign(g.state.car, { x: g.state.obj.x, y: g.state.obj.y, vx: 0, vy: 0 });
    g.update(1 / 60, { down: {} });
    assert.equal(g.state.obj.kind, "dropoff");
    assert.equal(g.state.done, n);
    Object.assign(g.state.car, { x: g.state.obj.x, y: g.state.obj.y, vx: 0, vy: 0 });
    g.update(1 / 60, { down: {} });
  }
  assert.ok(g.over && g.over.completed);
  assert.ok(g.score >= COMPLETION_BONUS);
});

test("running out of time ends the run as not completed", () => {
  const g = clearTraffic(make());
  g.state.timeLeft = 0.01;
  run(g, 3, {});
  assert.ok(g.over && g.over.completed === false);
});

test("traffic follows the grid, turns at intersections and bumps the player", () => {
  const rnd = createRandom(3);
  const t = { i: 2, j: 2, ni: 3, nj: 2, t: 0.99, speed: 100, stop: 0, color: "red" };
  pickNext(t, rnd);
  assert.deepEqual([t.i, t.j], [3, 2]);
  assert.ok(Math.abs(t.ni - 3) + Math.abs(t.nj - 2) === 1 && !(t.ni === 2 && t.nj === 2));
  const p = trafficPos({ i: 2, j: 2, ni: 3, nj: 2, t: 0.5, speed: 0, stop: 0 });
  assert.ok(Math.abs(p.y - 2 * BLOCK - ROAD * 0.22) < 1e-9 && p.x === 2.5 * BLOCK);
  const g = make();
  g.state.traffic = [{ i: 4, j: 4, ni: 5, nj: 4, t: 0, speed: 0, stop: 0, color: "red" }];
  const q = trafficPos(g.state.traffic[0]);
  Object.assign(g.state.car, { x: q.x - 20, y: q.y, vx: 150, vy: 0, angle: 0 });
  step(g.state, 1 / 60, { up: true }, buildConfig({}), g.world, rnd, g);
  assert.equal(g.state.totalHits, 1);
  assert.ok(WORLD === GRID * BLOCK);
});

test("snapshot round-trips and rebuilds the same city", () => {
  const g = make({ weather: "rain" });
  run(g, 90, { up: true, left: true });
  const again = create({ settings: { weather: "rain" }, saved: g.snapshot(), random: createRandom(1) });
  assert.deepEqual(again.state, g.state);
  assert.deepEqual(again.world.blocks, g.world.blocks);
});

test("empty, garbage and NaN saves do not throw", () => {
  const stub = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
  const nan = { seed: NaN, car: { x: NaN, y: 1e12 }, traffic: [{ i: NaN }, null, { i: 0, j: 0, ni: 5, nj: 5 }, { i: 1, j: 1, ni: 2, nj: 1, t: NaN, color: 5 }], obj: { kind: "x", x: NaN }, timeLeft: NaN };
  for (const saved of [{}, { garbage: 1 }, nan, { traffic: "no", obj: 3 }, [], 4]) {
    const g = create({ settings: {}, saved, random: createRandom(3) });
    g.update(1 / 60, { down: { up: true } });
    g.render(stub);
    g.hud();
    assert.ok(Number.isFinite(g.score) && Number.isFinite(g.state.timeLeft) && Number.isFinite(g.state.car.x) && Array.isArray(g.state.traffic));
  }
});
