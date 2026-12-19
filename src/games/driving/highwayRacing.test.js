import assert from "node:assert/strict";
import { test } from "node:test";
import { create, laneX, step, VEHICLES } from "./highwayRacing.js";

const noKeys = {};
const make = (settings) => create({ settings, random: () => 0.5 });

test("distance and score grow while driving", () => {
  const g = make({});
  for (let i = 0; i < 120; i++) g.update(1 / 60, { down: { up: true } });
  assert.ok(g.state.distance > 0 && g.score > 0 && !g.over);
});

test("speed is capped by the chosen vehicle", () => {
  const g = make({ vehicle: "hatchback" });
  for (let i = 0; i < 600 && !g.over; i++) { g.state.traffic = []; g.update(1 / 60, { down: { up: true } }); }
  assert.ok(g.state.speed <= VEHICLES.hatchback.top + 12.01);
});

test("colliding with traffic ends the run", () => {
  const g = make({});
  g.state.traffic = [{ lane: 2, y: 480 - 110, speed: 10, scored: false, color: "red" }];
  g.update(1 / 60, noKeys.down ?? { down: {} });
  assert.ok(g.over && g.over.completed === false);
});

test("overtaking an adjacent car awards a near-miss bonus", () => {
  const g = make({});
  g.state.x = laneX(2);
  g.state.traffic = [{ lane: 3, y: 480 - 110 + 70, speed: 10, scored: false, color: "red" }];
  g.update(1 / 60, { down: {} });
  assert.equal(g.state.nearMisses, 1);
  assert.equal(g.state.bonus, 25);
});

test("snapshot round-trips", () => {
  const g = make({});
  for (let i = 0; i < 30; i++) g.update(1 / 60, { down: { up: true } });
  const again = create({ saved: g.snapshot(), random: () => 0.5 });
  assert.equal(again.state.distance, g.state.distance);
});
