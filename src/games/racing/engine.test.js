import test from "node:test";
import assert from "node:assert/strict";
import { CAR, PLAYER_Y, ROAD, SPEED, collides, createState, laneX, restoreState, snapshot, step } from "./engine.js";

const none = { left: false, right: false, up: false, down: false };
const seeded = () => { let x = 7; return () => ((x = (x * 16807) % 2147483647) / 2147483647); };

test("score grows with distance", () => {
  const s = createState();
  for (let i = 0; i < 600; i++) step(s, 0.016, none, () => 0.99);
  assert.ok(s.score > 0 && s.distance > 0);
});

test("up/down change speed within limits", () => {
  const s = createState();
  for (let i = 0; i < 600; i++) step(s, 0.02, { ...none, up: true }, () => 0.5);
  assert.equal(s.speed, SPEED.max);
  const t = createState();
  for (let i = 0; i < 600; i++) step(t, 0.02, { ...none, down: true }, () => 0.5);
  assert.equal(t.speed, SPEED.min);
});

test("car stays inside road boundaries", () => {
  const s = createState();
  for (let i = 0; i < 200; i++) step(s, 0.02, { ...none, left: true }, () => 0.99);
  assert.ok(s.playerX >= ROAD.left);
  for (let i = 0; i < 400; i++) step(s, 0.02, { ...none, right: true }, () => 0.99);
  assert.ok(s.playerX + CAR.w <= ROAD.left + ROAD.width);
});

test("collision detected only on overlap", () => {
  const s = createState();
  s.enemies.push({ id: 1, lane: 0, x: s.playerX, y: PLAYER_Y + 2, speed: 50, color: "red" });
  assert.equal(collides(s), true);
  s.enemies[0].y = 10;
  assert.equal(collides(s), false);
  s.enemies[0].y = PLAYER_Y + 2;
  s.enemies[0].x = s.playerX + CAR.w + 1;
  assert.equal(collides(s), false);
  s.enemies[0].x = s.playerX; s.enemies[0].y = PLAYER_Y;
  step(s, 0.001, none);
  assert.equal(s.over, true);
});

test("enemies spawn, difficulty rises, and never block every lane", () => {
  const s = createState();
  const rand = seeded();
  let maxRow = 0;
  s.speed = 150;
  for (let i = 0; i < 4000 && !s.over; i++) {
    // keep player safe by teleporting away from traffic
    s.enemies = s.enemies.filter((e) => e.y < PLAYER_Y - 20 || e.y > PLAYER_Y + CAR.h + 5 || e.x !== s.playerX);
    step(s, 0.016, none, rand);
    s.over = false;
    maxRow = Math.max(maxRow, new Set(s.enemies.filter((e) => e.y > 0 && e.y < 24).map((e) => e.lane)).size);
  }
  assert.ok(s.level > 1);
  assert.ok(maxRow < ROAD.lanes);
});

test("snapshot round-trips and bad data is rejected", () => {
  const s = createState();
  s.enemies.push({ id: 1, lane: 2, x: laneX(2), y: 30, speed: 50, color: "green" });
  s.distance = 500; s.scroll = 40;
  const r = restoreState(JSON.parse(JSON.stringify(snapshot(s))));
  assert.equal(r.enemies.length, 1);
  assert.equal(r.distance, 500);
  assert.equal(restoreState({ playerX: "x" }), null);
  assert.equal(restoreState(null), null);
});
