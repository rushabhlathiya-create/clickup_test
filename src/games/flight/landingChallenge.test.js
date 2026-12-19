import assert from "node:assert/strict";
import { test } from "node:test";
import { create, glideSlopeAlt, initState, roundLayout, roundWeather, runwayLength, scoreTouchdown, venueFor } from "./landingChallenge.js";
import { createRandom } from "../../platform/random.js";
import { airspeed, getAircraft } from "./flightKit.js";

const idle = { down: {}, pressed: {} };
const run = (g, seconds, input = idle) => { for (let i = 0; i < seconds * 60 && !g.over; i++) g.update(1 / 60, input); };
const make = (settings = {}) => create({ settings, random: createRandom(21) });
const placeFinal = (g, dx, aboveGround, vy = -1.2, vx = 38) => {
  const s = g.state;
  Object.assign(s.f, { x: s.layout.x0 + dx, y: s.layout.y0 + aboveGround, vx, vy, pitch: 0.08, throttle: 0.15, onGround: false, airTime: 5 });
};

test("the glide slope descends 3 degrees to the aim point and difficulty scales per round", () => {
  const layout = roundLayout(getAircraft("light"), {}, 1, createRandom(1));
  assert.equal(glideSlopeAlt(layout, layout.aim), layout.y0);
  assert.ok(Math.abs(glideSlopeAlt(layout, layout.aim - 1000) - layout.y0 - 52.4) < 0.5);
  assert.ok(runwayLength(getAircraft("light"), 6) < runwayLength(getAircraft("light"), 1));
  assert.ok(Math.abs(roundWeather("windy", 6, "runway").wind) > Math.abs(roundWeather("windy", 1, "runway").wind));
  assert.equal(venueFor("mixed", 1), "runway");
  assert.equal(venueFor("mixed", 2), "carrier");
});

test("touchdown scoring rewards accuracy, gentle sink rate and attitude", () => {
  const ac = getAircraft("light"), layout = roundLayout(ac, {}, 1, createRandom(1));
  const perfect = scoreTouchdown(ac, layout, { x: layout.aim, vn: 0.5, tilt: 0.08 }, 1);
  const long = scoreTouchdown(ac, layout, { x: layout.aim + 200, vn: 0.5, tilt: 0.08 }, 1);
  const hard = scoreTouchdown(ac, layout, { x: layout.aim, vn: 3.5, tilt: 0.08 }, 1);
  const flat = scoreTouchdown(ac, layout, { x: layout.aim, vn: 0.5, tilt: -0.1 }, 1);
  assert.ok(perfect.total > long.total && perfect.total > hard.total && perfect.total > flat.total);
  assert.equal(perfect.accuracy + perfect.sink + perfect.attitude, 900);
  assert.ok(scoreTouchdown(ac, layout, { x: layout.aim, vn: 0.5, tilt: 0.08 }, 1, 1).total < perfect.total);
});

test("a smooth touchdown on the runway scores the round and advances", () => {
  const g = make({ aircraft: "light", rounds: 3 });
  placeFinal(g, 250 - 1, 8, -1.0);
  run(g, 30);
  assert.equal(g.state.roundScores.length >= 1 || g.state.round > 1, true, g.state.message);
  assert.ok(g.score > 500);
});

test("landing short costs a life and restarts the round", () => {
  const g = make({ aircraft: "light" });
  placeFinal(g, -300, 6, -2);
  run(g, 10);
  assert.equal(g.state.lives, 2);
  assert.ok(g.state.f.x < g.state.layout.x0 - 1000 || g.state.phase === "fail" || g.state.f.vx > 0);
  assert.equal(g.over, null);
});

test("running out of lives ends the challenge unfinished", () => {
  const g = make({ aircraft: "light" });
  g.state.lives = 1;
  placeFinal(g, -300, 6, -2);
  run(g, 10);
  assert.ok(g.over && g.over.completed === false);
});

test("landing every round completes the challenge", () => {
  const g = make({ aircraft: "light", rounds: 3, venue: "runway" });
  for (let i = 0; i < 3 && !g.over; i++) {
    placeFinal(g, g.state.layout.aim - g.state.layout.x0 - 1, 8, -1);
    for (let t = 0; t < 60 * 40 && !g.over && g.state.round === i + 1; t++) g.update(1 / 60, idle);
  }
  run(g, 10);
  assert.ok(g.over?.completed, g.over?.summary);
});

test("carrier arrestor wires stop the aircraft on the deck", () => {
  const g = make({ aircraft: "light", venue: "carrier", rounds: 3 });
  assert.equal(g.state.layout.venue, "carrier");
  placeFinal(g, 90, 8, -1.2, 38 + g.state.wind);
  run(g, 20);
  assert.ok(g.state.roundScores.length === 1 || g.state.round === 2, g.state.message);
});

test("the approach starts at the right airspeed whatever the wind", () => {
  const g = make({ aircraft: "light", venue: "carrier", weather: "windy" });
  const s = g.state;
  assert.ok(Math.abs(airspeed(s.f, s.wind) - getAircraft("light").vApp * 1.05) < 0.5);
});

test("snapshot round-trips mid-approach", () => {
  const g = make({ aircraft: "airliner" });
  run(g, 2);
  const again = create({ settings: { aircraft: "airliner" }, saved: g.snapshot(), random: createRandom(1) });
  assert.equal(again.state.f.x, g.state.f.x);
  assert.deepEqual(initState({ aircraft: "light" }, createRandom(2)).layout, initState({ aircraft: "light" }, createRandom(2)).layout);
});
