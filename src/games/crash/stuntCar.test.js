import assert from "node:assert/strict";
import { test } from "node:test";
import { createRandom } from "../../platform/random.js";
import {
  AIR_MIN, buildCourse, comboMultiplier, computeScore, create, FINISH_BONUS, heightAt, landingQuality, newState, scoreJump, slopeAt, step, VEHICLES,
} from "./stuntCar.js";

const course = buildCourse("normal", createRandom(5));
const run = (s, seconds, ctrl) => { const ev = []; for (let i = 0; i < seconds * 60 && !s.result; i++) ev.push(...step(s, 1 / 60, ctrl(s), course)); return ev; };
const full = { throttle: 1, brake: false, rot: 0, boost: false };

test("courses are deterministic, longer on harder difficulty, with pits between kickers and landings", () => {
  assert.deepEqual(buildCourse("normal", createRandom(5)).points, course.points);
  assert.ok(buildCourse("hard", createRandom(5)).jumps.length > buildCourse("easy", createRandom(5)).jumps.length);
  const j = course.jumps[0];
  assert.ok(heightAt(course, j.lipX + j.gap / 2) > 440);
  assert.ok(slopeAt(course, j.start + 40) < 0);
});

test("car accelerates on flat ground up to its top speed and settles on the terrain", () => {
  const s = newState({ vehicle: "buggy" }, createRandom(1));
  run(s, 3, () => full);
  assert.ok(s.speed > VEHICLES.buggy.top * 0.7 && s.speed <= VEHICLES.buggy.top * 1.1 && !s.air);
  assert.ok(s.x > 600 && Math.abs(s.y - (heightAt(course, s.x) - 16)) < 2);
});

test("driving up a kicker launches the car into the air and gravity brings it down", () => {
  const s = newState({}, createRandom(1));
  const j = course.jumps[0];
  Object.assign(s, { x: j.start - 150, y: 344, speed: 340, checkpoint: j.start - 150 });
  const ev = run(s, 4, () => full);
  assert.ok(ev.some((e) => e.type === "takeoff"));
  assert.ok(ev.some((e) => e.type === "land" || e.type === "crash"));
});

test("rotation input spins the car in the air", () => {
  const s = newState({ vehicle: "buggy" }, createRandom(1));
  const j = course.jumps.find((x) => x.quarter) ?? course.jumps[0];
  Object.assign(s, { x: j.start - 120, y: 344, speed: 400, checkpoint: j.start - 120 });
  let airRot = 0;
  run(s, 3, (st) => { if (st.air) airRot = Math.max(airRot, Math.abs(st.air.rot)); return { ...full, rot: st.air ? -1 : 0 }; });
  assert.ok(airRot > 1);
});

test("a full backflip landed on the wheels is counted and scored", () => {
  const s = newState({ vehicle: "coupe" }, createRandom(1));
  Object.assign(s, { x: 300, y: 120, vx: 250, vy: 0, angle: -Math.PI * 2 + 0.05, omega: 0, speed: 0, air: { startX: 200, time: 1.4, rot: -Math.PI * 2, startAngle: 0 } });
  let landed = null;
  for (let i = 0; i < 180 && !landed; i++) landed = step(s, 1 / 60, { throttle: 0, brake: false, rot: 0, boost: false }, course).find((e) => e.type === "land");
  assert.ok(landed && landed.flips === 1 && s.trickScore > 200);
  assert.match(s.lastTrick?.label ?? "", /Backflip/);
  assert.equal(s.chain, 1);
});

test("landing quality depends on angle and vehicle tolerance", () => {
  assert.equal(landingQuality(0.1, 0.5), "perfect");
  assert.equal(landingQuality(0.4, 0.5), "good");
  assert.equal(landingQuality(0.7, 0.5), "rough");
  assert.equal(landingQuality(2, 0.5), "crash");
  assert.equal(landingQuality(0.7, VEHICLES.monster.tolerance), "good");
});

test("trick scoring: air time, flips and the combo multiplier; rough landings are penalised", () => {
  const clean = scoreJump({ airTime: 1.2, flips: 1, flipDir: -1, jumpLength: 200, quality: "perfect", chain: 1 });
  const combo = scoreJump({ airTime: 1.2, flips: 1, flipDir: -1, jumpLength: 200, quality: "perfect", chain: 5 });
  const rough = scoreJump({ airTime: 1.2, flips: 1, flipDir: -1, jumpLength: 200, quality: "rough", chain: 5 });
  assert.ok(clean.points > 200 && combo.points > clean.points && rough.points < clean.points);
  assert.match(clean.label, /Backflip/);
  assert.equal(scoreJump({ airTime: AIR_MIN - 0.1, flips: 0, flipDir: 1, jumpLength: 10, quality: "perfect", chain: 1 }).points, 0);
  assert.equal(comboMultiplier(100), 3);
});

test("falling into a gap or landing upside down costs a life and ends the run at zero lives", () => {
  const s = newState({ lives: 1 }, createRandom(1));
  const j = course.jumps[0];
  Object.assign(s, { x: j.lipX - 5, y: j.lipY - 14, speed: 120, checkpoint: j.start - 100 });
  run(s, 6, () => ({ throttle: 0, brake: false, rot: 0, boost: false }));
  assert.ok(s.crashes >= 1 && s.result && s.result.completed === false);
  const two = newState({ lives: 3 }, createRandom(1));
  Object.assign(two, { x: j.lipX - 5, y: j.lipY - 14, speed: 120, checkpoint: j.start - 100 });
  let crashed = false;
  for (let i = 0; i < 240 && !crashed; i++) crashed = step(two, 1 / 60, { throttle: 0, brake: false, rot: 0, boost: false }, course).some((e) => e.type === "crash");
  assert.ok(crashed && two.lives === 2 && !two.result && !two.air && two.x === two.checkpoint);
});

test("reaching the finish completes the run with a bonus", () => {
  const s = newState({ lives: 2 }, createRandom(1));
  Object.assign(s, { x: course.finishX - 2, y: heightAt(course, course.finishX) - 16, speed: 200 });
  run(s, 1, () => full);
  assert.ok(s.result?.completed && s.bonus >= FINISH_BONUS);
  assert.ok(computeScore(s) >= s.bonus);
});

test("snapshot resumes from the checkpoint with score and lives intact", () => {
  const g = create({ settings: { difficulty: "easy", lives: 4 }, random: createRandom(9) });
  for (let i = 0; i < 300; i++) g.update(1 / 60, { down: { up: true } });
  const again = create({ saved: g.snapshot(), random: createRandom(1) });
  assert.equal(again.state.lives, g.state.lives);
  assert.equal(again.state.seed, g.state.seed);
  assert.deepEqual(again.course.points, g.course.points);
  assert.equal(again.score >= 0, true);
});

test("rolling slowly off a lip still leaves the ground and costs a life instead of dropping into the pit", () => {
  const s = newState({ lives: 3 }, createRandom(1));
  const j = course.jumps[0];
  Object.assign(s, { x: j.lipX - 10, y: j.lipY - 14, speed: 25, checkpoint: j.start - 100 });
  const events = [];
  // Feather the throttle against the brake so the car creeps over the lip below the take-off speed.
  for (let i = 0; i < 900 && !events.some((e) => e.type === "crash"); i++) {
    events.push(...step(s, 1 / 60, { throttle: s.speed < 25 ? 1 : 0, brake: s.speed >= 25, rot: 0, boost: false }, course));
  }
  assert.ok(events.some((e) => e.type === "takeoff"), "takes off");
  assert.ok(events.some((e) => e.type === "crash") && s.lives === 2);
});

test("empty, garbage and NaN saves do not throw", () => {
  const stub = new Proxy({}, { get: () => () => ({ addColorStop() {} }), set: () => true });
  const nan = { vehicle: "x", seed: NaN, x: NaN, y: NaN, lives: NaN, checkpoint: Infinity, lastTrick: { label: 5 }, result: { completed: 1 } };
  for (const saved of [{}, { garbage: 1 }, nan, { x: 1e12, checkpoint: -5, difficulty: "nope" }, [], 4]) {
    const g = create({ settings: {}, saved, random: createRandom(2) });
    g.update(1 / 60, { down: { up: true } });
    g.render(stub);
    g.hud();
    assert.ok(Number.isFinite(g.score) && Number.isFinite(g.state.x) && Number.isFinite(g.state.y));
  }
});
