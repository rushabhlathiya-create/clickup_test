import assert from "node:assert/strict";
import { test } from "node:test";
import { canUseRunway, checkConflicts, config, create, handlePointer, initState, landingRunway, movePlane, pickPlane, spawnPlane, step } from "./flightControl.js";
import { createRandom } from "../../platform/random.js";

const cfg = config({ airport: "dual", separation: "standard" });
const plane = (over = {}) => ({ id: 1, type: "prop", x: 400, y: 240, heading: 0, path: [], fuel: 90, state: "air", rw: -1, along: 0, ...over });
const noPointer = { pointer: { x: 0, y: 0, down: false, clicked: false } };

test("a plane follows the route that was dragged out from it", () => {
  const s = initState();
  const p = plane({ x: 100, y: 100 });
  s.planes = [p];
  handlePointer(s, { x: 102, y: 101, down: true, clicked: true });
  for (let x = 130; x <= 250; x += 20) handlePointer(s, { x, y: 101 + (x - 130), down: true, clicked: false });
  handlePointer(s, { x: 250, y: 220, down: false, clicked: false });
  assert.ok(p.path.length >= 5 && s.drawing === null);
  assert.equal(pickPlane(s, 105, 105)?.id, 1);
  assert.equal(pickPlane(s, 700, 400), null);
  const startHeading = p.heading;
  for (let i = 0; i < 120; i++) movePlane(p, 1 / 60);
  assert.ok(p.heading > startHeading + 0.3, "plane turns toward the route");
});

test("a plane lined up on a free threshold lands and scores; jets need the long runway", () => {
  const rw = cfg.runways[0], short = cfg.runways[1];
  assert.equal(canUseRunway("jet", short), false);
  assert.equal(canUseRunway("prop", short), true);
  const g = create({ settings: { airport: "dual" }, random: createRandom(1) });
  g.state.spawnIn = 99;
  g.state.planes = [plane({ x: rw.x - 4, y: rw.y, heading: rw.angle })];
  g.update(1 / 60, noPointer);
  assert.equal(g.state.landed, 1);
  assert.equal(g.score, 10);
  assert.equal(landingRunway(plane({ type: "jet", x: short.x, y: short.y, heading: short.angle }), cfg, []), -1);
  assert.equal(landingRunway(plane({ x: rw.x, y: rw.y, heading: rw.angle + 2 }), cfg, []), -1, "misaligned plane cannot land");
  assert.equal(landingRunway(plane({ x: rw.x, y: rw.y, heading: rw.angle }), cfg, [5]), -1, "busy runway");
});

test("planes that touch end the game, near passes only cost points", () => {
  const s = initState(); s.points = 40;
  s.planes = [plane({ id: 1, x: 300, y: 200 }), plane({ id: 2, x: 320, y: 200 })];
  const game = { over: null };
  checkConflicts(s, cfg, game);
  assert.equal(game.over, null);
  assert.equal(s.breaches, 1);
  assert.equal(s.points, 35);
  checkConflicts(s, cfg, game);
  assert.equal(s.breaches, 1, "same pair is not penalised twice");
  s.planes[1].x = 305;
  checkConflicts(s, cfg, game);
  assert.ok(game.over && game.over.completed === false && /collision/i.test(game.over.summary));
});

test("running out of fuel ends the shift", () => {
  const g = create({ settings: {}, random: createRandom(2) });
  g.state.spawnIn = 99;
  g.state.planes = [plane({ fuel: 0.01 })];
  g.update(1 / 60, noPointer);
  assert.ok(g.over && /fuel/.test(g.over.summary));
});

test("traffic spawns on the edges and gets denser as planes land", () => {
  const s = initState();
  const p = spawnPlane(s, cfg, createRandom(3));
  assert.ok(p && (p.x <= 0 || p.x >= 800 || p.y <= 0 || p.y >= 480));
  const game = { over: null };
  const a = initState(), b = initState(); b.landed = 30;
  step(a, 1.3, noPointer, cfg, () => 0.5, game); step(b, 1.3, noPointer, cfg, () => 0.5, game);
  assert.ok(b.spawnIn < a.spawnIn);
});

test("fast-forward doubles the simulation speed and snapshots round-trip", () => {
  const mk = () => create({ settings: { airport: "single" }, random: createRandom(5) });
  const a = mk(), b = mk();
  a.state.spawnIn = b.state.spawnIn = 0.01;
  a.update(0.5, { down: {}, pointer: noPointer.pointer });
  b.update(0.5, { down: { boost: true }, pointer: noPointer.pointer });
  assert.ok(b.state.time > a.state.time * 1.9);
  const again = create({ settings: { airport: "single" }, saved: b.snapshot(), random: createRandom(1) });
  assert.equal(again.state.planes.length, b.state.planes.length);
  assert.equal(again.score, b.score);
});

test("settings choose the airport layout, traffic and separation", () => {
  assert.equal(config({ airport: "single" }).runways.length, 1);
  assert.ok(config({ traffic: "heavy" }).interval < config({ traffic: "light" }).interval);
  assert.ok(config({ separation: "strict" }).sepR > config({ separation: "relaxed" }).sepR);
});
