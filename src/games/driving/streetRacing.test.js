import assert from "node:assert/strict";
import { test } from "node:test";
import { COUNTDOWN, create, finishScore, laneX, placePoints, racePosition, step, TRACK_LENGTH, VEHICLES } from "./streetRacing.js";

const make = (settings) => create({ settings, random: () => 0.5 });
const go = (g) => { g.state.countdown = 0; return g; };
const drive = (g, frames, down = { up: true }) => { for (let i = 0; i < frames && !g.over; i++) g.update(1 / 60, { down }); };

test("nothing moves during the countdown, then the car accelerates", () => {
  const g = make({});
  drive(g, 60);
  assert.equal(g.state.dist, 0);
  assert.ok(g.state.countdown < COUNTDOWN);
  go(g);
  drive(g, 90);
  assert.ok(g.state.speed > 10 && g.state.dist > 0);
});

test("top speed is capped by the vehicle and nitro raises it", () => {
  const g = go(make({ vehicle: "gt" }));
  g.state.opps = [];
  drive(g, 900);
  assert.ok(g.state.speed <= VEHICLES.gt.top + 0.01);
  const n = go(make({ vehicle: "gt" }));
  n.state.opps = [];
  drive(n, 300, { up: true, boost: true });
  assert.ok(n.state.speed > VEHICLES.gt.top + 5 && n.state.speed <= VEHICLES.gt.top + 20.01 && n.state.nitro < 100);
});

test("crossing the line first scores place and time points and completes the run", () => {
  const g = go(make({}));
  g.state.dist = TRACK_LENGTH - 1;
  g.state.speed = 60;
  g.state.time = 50;
  g.update(1 / 30, { down: { up: true } });
  assert.equal(g.state.place, 1);
  assert.ok(g.over.completed);
  assert.equal(g.score, finishScore(1, g.state.time));
  assert.ok(g.score > placePoints(1));
});

test("finishing outside the top three is not a completion", () => {
  const g = go(make({}));
  g.state.opps.forEach((o) => { o.finished = true; });
  g.state.dist = TRACK_LENGTH - 1;
  g.state.speed = 60;
  g.update(1 / 30, { down: { up: true } });
  assert.equal(g.state.place, 6);
  assert.equal(g.over.completed, false);
  assert.ok(placePoints(1) > placePoints(6));
});

test("hitting an opponent costs speed and counts a collision", () => {
  const g = go(make({}));
  g.state.opps = [{ id: 0, dist: 3, lane: 1, targetLane: 1, x: laneX(1), speed: 20, laneCool: 9, cruise: 20, color: "red", finished: false }];
  g.state.x = laneX(1);
  g.state.speed = 60;
  step(g.state, 1 / 60, { up: true }, VEHICLES.tuner, () => 0.5, g, null);
  assert.equal(g.state.crashes, 1);
  assert.ok(g.state.speed < 40);
});

test("race position reflects who is ahead and the time limit ends the run", () => {
  const g = go(make({}));
  g.state.opps.forEach((o, i) => { o.dist = i < 2 ? 500 : -50; });
  assert.equal(racePosition(g.state), 3);
  g.state.time = 150;
  g.update(1 / 60, { down: {} });
  assert.equal(g.over.completed, false);
});

test("snapshot round-trips", () => {
  const g = go(make({}));
  drive(g, 120);
  const again = create({ saved: g.snapshot(), random: () => 0.5 });
  assert.equal(again.state.dist, g.state.dist);
  assert.equal(again.state.opps.length, 5);
});

test("empty, garbage and NaN saves do not throw", () => {
  const stub = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
  const nan = { time: NaN, dist: NaN, x: "a", opps: [null, { dist: NaN, lane: 99 }, 5], finalScore: NaN, place: "x", countdown: NaN };
  for (const saved of [{}, { garbage: 1 }, nan, { opps: "no", finalScore: 1e12 }, [], 4]) {
    const g = create({ settings: {}, saved, random: () => 0.5 });
    g.update(1 / 60, { down: { up: true } });
    g.render(stub);
    g.hud();
    assert.ok(Number.isFinite(g.score) && g.state.opps.length === 5 && g.state.opps.every((o) => Number.isFinite(o.dist)));
  }
});
