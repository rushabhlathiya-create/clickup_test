import assert from "node:assert/strict";
import { test } from "node:test";
import { applyDamage, boundsRect, collideBodies, createCar, damageEffects, driveCar, forwardSpeed, health, makeBox, satMtv, corners } from "./crashKit.js";

test("throttle accelerates up to the vehicle top speed", () => {
  const c = createCar("sedan", 100, 100, 0);
  for (let i = 0; i < 600; i++) driveCar(c, 1 / 60, { throttle: 1 });
  assert.ok(forwardSpeed(c) > c.top * 0.8 && forwardSpeed(c) <= c.top);
});

test("head-on collision transfers momentum and reports closing speed", () => {
  const a = createCar("sedan", 100, 100, 0), b = createCar("suv", 144, 100, Math.PI);
  a.vx = 200; b.vx = -100;
  const hit = collideBodies(a, b);
  assert.ok(hit && Math.abs(hit.speed - 300) < 1);
  assert.ok(a.vx < 0 && b.vx > -100);
});

test("a heavy truck barely moves when hit by a light car, a wall does not move", () => {
  const car = createCar("sports", 100, 100, 0), truck = createCar("truck", 140, 100, 0);
  car.vx = 200;
  collideBodies(car, truck);
  assert.ok(truck.vx < car.vx + 200 && Math.abs(truck.vx) < 100);
  const wall = makeBox(160, 100, 20, 200), c2 = createCar("sedan", 135, 100, 0);
  c2.vx = 150;
  collideBodies(c2, wall);
  assert.equal(wall.vx, 0);
  assert.ok(c2.vx <= 0);
});

test("damage lands in the struck zone, scales with speed and toughness", () => {
  const soft = createCar("sports", 0, 0, 0), tough = createCar("truck", 0, 0, 0);
  const a = applyDamage(soft, { x: 20, y: 0 }, 150);
  const b = applyDamage(tough, { x: 30, y: 0 }, 150);
  assert.equal(a.zone, "front");
  assert.ok(a.amount > b.amount && soft.zones.engine > 0 && health(soft) < 100);
  assert.equal(applyDamage(soft, { x: 0, y: 10 }, 10).zone, null);
  const side = createCar("sedan", 0, 0, 0);
  assert.equal(applyDamage(side, { x: 0, y: -10 }, 100).zone, "left");
});

test("engine and wheel damage degrade power and add steering pull", () => {
  const c = createCar("sedan", 0, 0, 0);
  const fresh = damageEffects(c);
  c.zones.engine = 90; c.zones.right = 60; c.zones.wheels = 80;
  const hurt = damageEffects(c);
  assert.ok(hurt.power < fresh.power && hurt.burning && Math.abs(hurt.pull) > 0.2);
});

test("arena bounds bounce a car back inside", () => {
  const c = createCar("sedan", 5, 100, Math.PI);
  c.vx = -200;
  const hit = boundsRect(c, { x: 0, y: 0, w: 800, h: 480 });
  assert.ok(hit && c.vx > 0 && corners(c).every((p) => p.x >= -0.01));
  assert.ok(satMtv(corners(createCar("sedan", 0, 0)), corners(createCar("sedan", 100, 0)), { x: 0, y: 0 }, { x: 100, y: 0 }) === null);
});
