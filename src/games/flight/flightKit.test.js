import assert from "node:assert/strict";
import { test } from "node:test";
import registry from "./index.js";
import catalog from "../../../server/catalog/flight.js";
import { createRandom } from "../../platform/random.js";
import { AIRCRAFT, cameraFor, createFlight, createFx, createTerrain, explode, gustAt, liftCoef, startRoll, stepFlight, toScreen } from "./flightKit.js";

// A canvas stand-in that accepts every 2D call, so render() paths are exercised without a DOM.
const fakeCtx = () => new Proxy({}, {
  get: (t, k) => (k in t ? t[k] : k === "createLinearGradient" ? () => ({ addColorStop() {} }) : () => {}),
  set: (t, k, v) => { t[k] = v; return true; },
});
const KEYS = ["left", "right", "up", "down", "action", "boost", "brake", "extra", "extra2"];

test("every catalog entry has a registered module with a matching contract", async () => {
  assert.equal(catalog.length, 6);
  for (const entry of catalog) {
    assert.ok(registry[entry.id], entry.id);
    assert.ok(entry.config.maxScorePerSecond > 0 && entry.config.goalScore < entry.config.maxScore);
    const mod = (await registry[entry.id].load()).default;
    const settings = Object.fromEntries(entry.config.settings.map((s) => [s.key, s.default]));
    const game = mod.create({ settings, random: createRandom(5) });
    assert.equal(typeof game.update, "function");
    assert.equal(typeof game.render, "function");
    assert.equal(typeof game.score, "number");
  }
});

test("every game survives random play with every aircraft/setting and always renders", async () => {
  for (const entry of catalog) {
    const mod = (await registry[entry.id].load()).default;
    const combos = [{}];
    for (const setting of entry.config.settings.filter((s) => s.type === "select")) for (const o of setting.options) combos.push({ [setting.key]: o.value });
    for (const combo of combos) {
      const settings = { ...Object.fromEntries(entry.config.settings.map((s) => [s.key, s.default])), ...combo };
      const rand = createRandom(99);
      const game = mod.create({ settings, random: createRandom(7) });
      const ctx = fakeCtx();
      const held = {};
      for (let i = 0; i < 60 * 25 && !game.over; i++) {
        if (i % 40 === 0) for (const k of KEYS) held[k] = rand() < 0.3;
        const pressed = {};
        if (i % 90 === 0) pressed[KEYS[Math.floor(rand() * KEYS.length)]] = true;
        game.update(1 / 60, { down: held, pressed, pointer: { x: rand() * 800, y: rand() * 480, down: rand() < 0.5, clicked: rand() < 0.1 } });
        if (i % 30 === 0) game.render(ctx);
        assert.ok(Number.isFinite(game.score), `${entry.id} ${JSON.stringify(combo)} score`);
        if (game.state.f) assert.ok(Number.isFinite(game.state.f.x + game.state.f.y + game.state.f.pitch), `${entry.id} ${JSON.stringify(combo)} state`);
      }
      assert.ok(game.hud().every((h) => h.label && h.value !== undefined));
      assert.ok(game.score <= entry.config.maxScore);
    }
  }
});

test("render never mutates game state", async () => {
  for (const entry of catalog) {
    const mod = (await registry[entry.id].load()).default;
    const settings = Object.fromEntries(entry.config.settings.map((st) => [st.key, st.default]));
    const game = mod.create({ settings, random: createRandom(3) });
    for (let i = 0; i < 300 && !game.over; i++) game.update(1 / 60, { down: { right: true, up: i % 120 < 20 }, pressed: {}, pointer: { x: 0, y: 0, down: false, clicked: false } });
    const before = JSON.stringify(game.snapshot());
    game.render(fakeCtx());
    assert.equal(JSON.stringify(game.snapshot()), before, entry.id);
  }
});

test("terrain generators produce water, runways and building skylines", () => {
  const ocean = createTerrain({ kind: "ocean", seed: 4, runways: [{ x0: 1000, x1: 2000 }] });
  assert.equal(ocean.surfaceAt(1500), "runway");
  assert.ok(ocean.floorAt(1500) >= 6);
  assert.ok([-3000, -2000, -500].some((x) => ocean.surfaceAt(x) === "water"));
  const city = createTerrain({ kind: "city", seed: 2 });
  const heights = Array.from({ length: 80 }, (_, i) => city.height(i * 27));
  assert.ok(Math.max(...heights) > 60 && Math.min(...heights) < 10);
  const same = createTerrain({ kind: "hills", seed: 8 }), again = createTerrain({ kind: "hills", seed: 8 });
  assert.equal(same.height(1234), again.height(1234));
});

test("stall behaviour: lift peaks at the critical angle and slow flight loses lift", () => {
  const ac = AIRCRAFT.fighter;
  const peak = liftCoef(ac.aStall, ac.clMax, ac.aStall);
  assert.ok(liftCoef(ac.aStall + 0.15, ac.clMax, ac.aStall) < peak);
  const fast = createFlight(ac, { y: 2000, speed: 150, pitch: 0.12, gearDown: false });
  const slow = createFlight(ac, { y: 2000, speed: 35, pitch: 0.12, gearDown: false });
  stepFlight(fast, ac, 0.1, { pitch: 0, throttleSet: 0 }, {});
  stepFlight(slow, ac, 0.1, { pitch: 0, throttleSet: 0 }, {});
  assert.ok(fast.vy > slow.vy);
  assert.ok(slow.stalled && !fast.stalled);
});

test("ground contact: soft touchdown survives, steep impact destroys, gear-up scrapes", () => {
  const ac = AIRCRAFT.light, terrain = createTerrain({ kind: "flat", runways: [{ x0: 0, x1: 3000, y: 0 }] });
  const soft = createFlight(ac, { x: 100, y: 7, speed: 35, pitch: 0.06 });
  soft.vy = -1; soft.airTime = 3;
  let events = [];
  for (let i = 0; i < 60 && !soft.crashed; i++) events.push(...stepFlight(soft, ac, 1 / 60, { throttleSet: 0 }, { terrain }));
  assert.ok(events.some((e) => e.type === "touchdown" && e.damage === 0) && !soft.crashed && soft.onGround);
  const hard = createFlight(ac, { x: 100, y: 30, speed: 40, pitch: -0.6 });
  hard.vy = -45; hard.airTime = 3;
  events = [];
  for (let i = 0; i < 60 && !hard.crashed; i++) events.push(...stepFlight(hard, ac, 1 / 60, {}, { terrain }));
  assert.ok(hard.crashed && events.some((e) => e.type === "crash"));
  const belly = createFlight(ac, { x: 100, y: 7, speed: 35, pitch: 0.04, gearDown: false });
  belly.vy = -1; belly.airTime = 3;
  for (let i = 0; i < 120 && !belly.crashed; i++) stepFlight(belly, ac, 1 / 60, { throttleSet: 0 }, { terrain });
  assert.ok(belly.hp < ac.hp);
});

test("roll animation completes a full turn exactly once and gusts are deterministic", () => {
  const ac = AIRCRAFT.light, f = createFlight(ac, { y: 800, speed: 55, gearDown: false });
  assert.ok(startRoll(f, 1, true));
  assert.equal(startRoll(f, 1, true), false);
  const ev = [];
  for (let i = 0; i < 200; i++) ev.push(...stepFlight(f, ac, 1 / 60, {}, {}));
  assert.equal(ev.filter((e) => e.type === "roll").length, 1);
  assert.equal(gustAt(3, 0.5, 2), gustAt(3, 0.5, 2));
  assert.equal(gustAt(3, 0, 2), 0);
});

test("camera and effects helpers are consistent", () => {
  const f = createFlight(AIRCRAFT.light, { x: 500, y: 300, speed: 50 });
  const cam = cameraFor(f, createTerrain({ kind: "flat" }), 0.6);
  const p = toScreen(cam, cam.x, cam.y);
  assert.ok(Math.abs(p.x - 400) < 1e-9 && Math.abs(p.y - 240) < 1e-9);
  const fx = createFx(50);
  explode(fx, 0, 0, createRandom(1), 1);
  assert.ok(fx.list.length > 10 && fx.list.length <= 50);
  for (let i = 0; i < 400; i++) fx.update(1 / 60);
  assert.equal(fx.list.length, 0);
});
