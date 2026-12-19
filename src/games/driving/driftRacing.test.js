import assert from "node:assert/strict";
import { test } from "node:test";
import { bankChain, buildTrack, create, createState, driftScore, LAP_BONUS, step, trackFrame, VEHICLES } from "./driftRacing.js";

globalThis.Path2D ??= class { moveTo() {} lineTo() {} closePath() {} };
const make = (settings = {}) => create({ settings });
const run = (g, frames, down) => { for (let i = 0; i < frames && !g.over; i++) g.update(1 / 60, { down }); };

test("throttle accelerates along the heading and drag limits top speed", () => {
  const g = make();
  run(g, 60, { up: true });
  assert.ok(Math.hypot(g.state.vx, g.state.vy) > 100);
  run(g, 600, { up: true });
  assert.ok(Math.hypot(g.state.vx, g.state.vy) <= VEHICLES.rwd.top + 1);
});

// A track so wide that walls never matter, for pure physics checks.
const openTrack = { points: Array.from({ length: 8 }, (_, i) => ({ x: 4000 + Math.cos(i * 0.785) * 4000, y: 4000 + Math.sin(i * 0.785) * 4000 })), half: 1e6 };
const openState = () => ({ ...createState(openTrack, 60), x: 4000, y: 4000, angle: 0 });

test("handbrake turn builds lateral velocity (a drift) and earns points", () => {
  const s = openState();
  s.vx = 240;
  const game = { over: null };
  let maxSlip = 0, sawDrift = false;
  for (let i = 0; i < 40; i++) {
    step(s, 1 / 60, { up: true, left: true, brake: true }, VEHICLES.rwd, openTrack, game, null);
    maxSlip = Math.max(maxSlip, s.slip);
    sawDrift ||= s.drifting;
  }
  assert.ok(maxSlip > 0.3, `slip ${maxSlip}`);
  assert.ok(sawDrift && s.pending > 0 && s.combo >= 1);
});

test("the same turn with grip (no handbrake) stays below the drift threshold", () => {
  const s = openState();
  s.vx = 200;
  for (let i = 0; i < 50; i++) step(s, 1 / 60, { left: true }, VEHICLES.awd, openTrack, { over: null }, null);
  assert.ok(s.slip < 0.3, `slip ${s.slip}`);
  assert.equal(s.pending, 0);
});

test("a straight drive with grip does not drift", () => {
  const g = make();
  run(g, 120, { up: true });
  assert.equal(g.state.pending, 0);
});

test("banking a chain moves pending points into the score", () => {
  const s = createState(buildTrack("speedway"), 60);
  s.pending = 321.9;
  s.combo = 3;
  bankChain(s);
  assert.equal(s.pending, 0);
  assert.equal(driftScore(s), 321);
  assert.equal(s.combo, 1);
});

test("hitting a wall bounces the car, counts it and loses the chain", () => {
  const track = buildTrack("speedway");
  const s = createState(track, 60);
  s.pending = 500; s.combo = 4;
  s.x += 0; s.y += 30; // 30 px off the centre line, below the start
  const f = trackFrame(track, s.x, s.y);
  s.x = f.cx + f.nx * (track.half - 12); s.y = f.cy + f.ny * (track.half - 12);
  s.angle = Math.atan2(f.ny, f.nx); // pointing at the wall
  s.vx = Math.cos(s.angle) * 200; s.vy = Math.sin(s.angle) * 200;
  step(s, 1 / 60, { up: true }, VEHICLES.rwd, track, { over: null }, null);
  assert.equal(s.walls, 1);
  assert.equal(s.pending, 0);
  assert.ok(trackFrame(track, s.x, s.y).d <= track.half);
});

test("completing a lap awards the lap bonus and the timer ends the run", () => {
  const track = buildTrack("clover");
  const s = createState(track, 60);
  const game = { over: null };
  // Teleport the car around the centre line one point at a time.
  for (let lap = 0; lap < 1; lap++) {
    for (let i = 1; i <= track.points.length; i++) {
      const p = track.points[i % track.points.length];
      s.x = p.x; s.y = p.y; s.vx = s.vy = 0;
      step(s, 1 / 60, {}, VEHICLES.rwd, track, game, null);
    }
  }
  assert.equal(s.laps, 1);
  assert.equal(s.lapPoints, LAP_BONUS);
  s.timeLeft = 0.001;
  s.pending = 80;
  step(s, 1 / 60, {}, VEHICLES.rwd, track, game, null);
  assert.ok(game.over && game.over.completed === false);
  assert.ok(driftScore(s) >= LAP_BONUS + 80);
});

test("snapshot round-trips", () => {
  const g = make({ track: "twisty", vehicle: "awd" });
  run(g, 90, { up: true, left: true });
  const again = create({ settings: { track: "twisty", vehicle: "awd" }, saved: g.snapshot() });
  assert.deepEqual(again.state, g.state);
});

test("hostile saved lap progress cannot freeze the loop or inflate lap points", () => {
  const stub = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
  const hostile = { ...createState(buildTrack("speedway"), 90), cum: 1e12, laps: 5, lapPoints: 1e9, timeLeft: 80 };
  const t0 = Date.now();
  const g = create({ settings: {}, saved: JSON.parse(JSON.stringify(hostile)) });
  g.update(1 / 60, { down: { up: true } });
  assert.ok(Date.now() - t0 < 1000);
  assert.ok(g.state.laps <= 5 + 3 && g.state.lapPoints === g.state.laps * LAP_BONUS);
  g.render(stub);
});

test("empty, garbage and NaN saves do not throw and still end by the timer", () => {
  const stub = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
  const nan = { x: NaN, y: "a", timeLeft: NaN, cum: NaN, laps: NaN, vx: Infinity, angle: NaN, banked: -5 };
  for (const saved of [{}, { garbage: 1 }, nan, { timeLeft: 1e12 }, [], 6]) {
    const g = create({ settings: {}, saved });
    g.update(1 / 60, { down: { up: true } });
    g.render(stub);
    g.hud();
    assert.ok(Number.isFinite(g.score) && Number.isFinite(g.state.timeLeft) && g.state.timeLeft <= 120);
  }
});
