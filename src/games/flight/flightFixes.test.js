import assert from "node:assert/strict";
import { test } from "node:test";
import catalog from "../../../server/catalog/flight.js";
import { createRandom } from "../../platform/random.js";
import * as emergency from "./emergencyLanding.js";
import * as crash from "./planeCrashSimulator.js";
import * as sim from "./flightSimulator.js";
import * as challenge from "./landingChallenge.js";
import * as stunts from "./airplaneStunts.js";
import * as control from "./flightControl.js";
import { createFlight, createTerrain, getAircraft, stepFlight } from "./flightKit.js";

const fakeCtx = () => new Proxy({}, {
  get: (t, k) => (k in t ? t[k] : k === "createLinearGradient" ? () => ({ addColorStop() {} }) : k === "measureText" ? () => ({ width: 10 }) : () => {}),
  set: (t, k, v) => { t[k] = v; return true; },
});
const idle = { down: {}, pressed: {}, pointer: { x: 0, y: 0, down: false, clicked: false } };
const run = (g, seconds, input = idle) => { for (let i = 0; i < seconds * 60 && !g.over; i++) g.update(1 / 60, input); };

// ---- (A) stopping is detected for a dead engine even though the throttle lever is still forward ----
test("a rolling aircraft with a dead engine / empty tank / dead power stops even with the throttle forward", () => {
  const ac = getAircraft("light");
  const terrain = createTerrain({ kind: "flat", runways: [{ x0: 0, x1: 3000, y: 4 }] });
  const roll = (mutate) => {
    const f = createFlight(ac, { x: 100, y: 4 + ac.gear, speed: 20, onGround: true, gearDown: true, throttle: 0.6 });
    mutate(f);
    let stopped = false;
    for (let i = 0; i < 60 * 40 && !stopped; i++) stopped = stepFlight(f, ac, 1 / 60, { brake: true, throttleSet: 0.6 }, { terrain }).some((e) => e.type === "stopped");
    return stopped;
  };
  assert.equal(roll((f) => { f.engine = 0; }), true);
  assert.equal(roll((f) => { f.fuel = 0; }), true);
  assert.equal(roll(() => {}), false, "a live engine at 60% throttle keeps the aircraft from being 'stopped'");
});

test("emergency landing: a landing with the engine dead ends the run as landed and scores", () => {
  const g = emergency.create({ settings: { aircraft: "light", emergency: "engineOut" }, random: createRandom(11) });
  const s = g.state, rw = s.terrainDef.runways[1];
  s.f.throttle = 0.6; // the lever is not lowered by the failure
  Object.assign(s.f, { onGround: false, airTime: 5, gearDown: true, x: rw.x0 + 100, y: 4 + 40, vx: 36, vy: -1, pitch: 0.05 });
  s.f.y = createTerrain(s.terrainDef).floorAt(s.f.x) + 25;
  run(g, 60, { down: { brake: true }, pressed: {}, pointer: idle.pointer });
  assert.ok(g.over, "run must end");
  assert.equal(s.outcome, "landed");
  assert.ok(g.score > 0);
});

test("emergency landing: the time cap ends a run that never lands and scores what happened", () => {
  const g = emergency.create({ settings: { aircraft: "light", emergency: "engineOut" }, random: createRandom(11) });
  g.state.time = 10000;
  run(g, 5);
  assert.ok(g.over && g.over.completed === false);
  assert.equal(g.state.outcome === "timeout" || g.state.outcome === "crash", true);
  const h = emergency.create({ settings: { aircraft: "light", emergency: "engineOut" }, random: createRandom(11) });
  h.state.f.y = 3000; h.state.f.vx = 30; h.state.f.vy = 0; h.state.time = 10000;
  run(h, 5);
  assert.equal(h.state.outcome, "timeout");
  assert.equal(h.score, 0);
  assert.match(h.over.summary, /Time limit/);
});

// ---- (B) landings after failures are recognised ----
test("plane crash simulator: landing with engine out, fire, fuel leak or empty tank is scored as landed", () => {
  for (const mutate of [(f) => { f.engine = 0; }, (f) => { f.engine = 0; f.onFire = true; }, (f) => { f.fuelLeak = 7; f.engine = 0; }, (f) => { f.fuel = 0; }]) {
    const g = crash.create({ settings: { aircraft: "light", environment: "city", failures: "mild" }, random: createRandom(7) });
    const s = g.state, rw = s.terrainDef.runways[0];
    s.failures = [];
    Object.assign(s.f, { gearDown: true, x: rw.x0 + 100, y: 30, vx: 34, vy: -1, pitch: 0.05, throttle: 0.65 });
    mutate(s.f);
    run(g, 60, { down: { brake: true }, pressed: {}, pointer: idle.pointer });
    assert.ok(g.over, "run should end once stopped");
    assert.equal(s.outcome, "landed");
    assert.ok(g.score >= 500, `score ${g.score}`);
  }
});

test("flight simulator: landing on the destination with an empty tank or dead engine is recognised and scored", () => {
  for (const mutate of [(f) => { f.fuel = 0; }, (f) => { f.engine = 0; }]) {
    const g = sim.create({ settings: { aircraft: "light", route: "short" }, random: createRandom(5) });
    const s = g.state, dest = s.terrainDef.runways[1];
    s.wps.forEach((w) => { w.status = 1; });
    s.tookOff = true;
    Object.assign(s.f, { onGround: false, airTime: 5, x: dest.x0 + 150, y: 25, vx: 36, vy: -1, pitch: 0.05, throttle: 0.6, gearDown: true });
    mutate(s.f);
    run(g, 60, { down: { brake: true }, pressed: {}, pointer: idle.pointer });
    assert.ok(g.over?.completed, g.over?.summary);
    assert.equal(s.outcome, "landed");
    assert.ok(g.score > 300);
  }
});

// ---- (C) saved state keeps its own aircraft / weather / venue ----
test("restoring uses the saved aircraft, weather and venue, not the live settings", () => {
  const live = { aircraft: "glider", weather: "storm", venue: "carrier", scene: "mountains", rounds: 8 };
  const mk = (mod, settings) => mod.create({ settings, random: createRandom(3) });
  const cases = [
    [crash, { aircraft: "cargo", environment: "city" }], [sim, { aircraft: "cargo", weather: "windy" }], [emergency, { aircraft: "cargo", emergency: "engineOut" }],
    [challenge, { aircraft: "cargo", weather: "windy", venue: "runway", rounds: 3 }], [stunts, { aircraft: "cargo", scene: "sea" }],
  ];
  for (const [mod, settings] of cases) {
    const g = mk(mod, settings);
    const again = mod.create({ settings: live, saved: g.snapshot(), random: createRandom(1) });
    assert.equal(again.state.aircraft, "cargo");
    assert.equal(again.state.f.hp, getAircraft("cargo").hp);
    assert.doesNotThrow(() => { again.hud(); again.update(1 / 60, idle); again.render(fakeCtx()); });
  }
  assert.equal(mk(sim, { aircraft: "cargo", weather: "windy" }).snapshot().weather, "windy");
  const lc = mk(challenge, { aircraft: "cargo", weather: "windy", venue: "runway", rounds: 3 });
  const re = challenge.create({ settings: live, saved: lc.snapshot(), random: createRandom(1) });
  assert.equal(re.rounds, 3);
  assert.equal(re.state.venue, "runway");
  re.state.phase = "result"; re.state.pause = 0.01; re.state.touch = { x: 0, vn: 1, tilt: 0 };
  re.update(1 / 60, idle); re.update(1 / 60, idle);
  assert.equal(re.state.layout.venue, "runway");
  assert.equal(re.state.turbulence, challenge.roundWeather("windy", 2, "runway").turbulence);
  assert.equal(mk(stunts, { aircraft: "cargo", scene: "sea" }).snapshot().scene, "sea");
});

// ---- (D) barrel roll score rate ----
test("barrel-roll spam is limited by a cooldown and the catalog rate covers the true maximum", () => {
  const g = stunts.create({ settings: { aircraft: "fighter", scene: "sea" }, random: createRandom(33) });
  g.state.nextIdx = 1e5; g.state.combo = 20; g.state.comboT = 6;
  for (let i = 0; i < 60 * 20 && !g.over; i++) { g.state.comboT = 6; g.update(1 / 60, { down: {}, pressed: { extra: i % 2 === 0, extra2: i % 2 === 1 } }); }
  assert.ok(g.state.rolls <= Math.ceil(20 / stunts.ROLL_COOLDOWN), `rolls ${g.state.rolls}`);
  const entry = catalog.find((c) => c.id === "airplane-stunts");
  assert.ok(stunts.maxScoreRate() < entry.config.maxScorePerSecond, `${stunts.maxScoreRate()} vs ${entry.config.maxScorePerSecond}`);
});

// ---- (E) catalog touch lists ----
test("games that read flaps declare the extra2 touch button", () => {
  for (const id of ["plane-crash-simulator", "flight-simulator", "emergency-landing", "landing-challenge", "airplane-stunts"]) {
    assert.ok(catalog.find((c) => c.id === id).config.touch.includes("extra2"), id);
  }
});

// ---- (F) hostile / partial saved objects never throw ----
const GAMES = [
  ["plane-crash", crash, { aircraft: "light", environment: "ocean", objective: "destroy" }],
  ["flight-sim", sim, { aircraft: "light" }],
  ["emergency", emergency, { aircraft: "light" }],
  ["landing", challenge, { aircraft: "light", venue: "mixed", rounds: 3 }],
  ["stunts", stunts, { aircraft: "fighter" }],
  ["control", control, {}],
];

const poison = (v, bad) => {
  if (Array.isArray(v)) return v.map((x) => poison(x, bad));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, poison(x, bad)]));
  return typeof v === "number" ? bad : v;
};

test("create() with empty, garbage, NaN-poisoned and wrong-typed saved objects never throws and stays playable", () => {
  for (const [name, mod, settings] of GAMES) {
    const base = mod.create({ settings, random: createRandom(5) });
    run(base, 1);
    const snap = base.snapshot();
    const hostile = [
      {}, [], "x", 5, true, { f: 5, terrainDef: "x", planes: "x" }, { f: {}, terrainDef: {}, layout: {}, planes: [{}] },
      poison(snap, NaN), poison(snap, Infinity), poison(snap, -1e308), poison(snap, "7"),
      { ...snap, terrainDef: { kind: "nope", seed: 1, runways: [{ x0: 5, x1: 1 }] } },
      { ...snap, f: { ...snap.f, x: NaN } }, { ...snap, aircraft: "__proto__", weather: "constructor", scene: "toString" },
      { ...snap, wps: [null, 3, { x: "a" }], failures: "x", targets: [null], planes: [null, { type: "zzz" }], roundScores: "x", popups: [1], trail: [null] },
    ];
    for (const saved of hostile) {
      let g;
      assert.doesNotThrow(() => { g = mod.create({ settings, saved, random: createRandom(2) }); }, `${name} create ${JSON.stringify(saved)?.slice(0, 80)}`);
      assert.doesNotThrow(() => {
        g.hud();
        for (let i = 0; i < 90; i++) g.update(1 / 60, { down: { right: i % 3 === 0, up: i % 5 === 0 }, pressed: { extra: i === 10, action: i === 20, extra2: i === 30 }, pointer: { x: 100, y: 100, down: i % 2 === 0, clicked: i % 7 === 0 } });
        g.render(fakeCtx());
        g.hud();
        g.snapshot();
      }, `${name} play ${JSON.stringify(saved)?.slice(0, 80)}`);
      assert.ok(Number.isFinite(g.score), name);
    }
  }
});

test("a valid snapshot still restores exactly", () => {
  for (const [name, mod, settings] of GAMES) {
    const g = mod.create({ settings, random: createRandom(5) });
    run(g, 2);
    const snap = g.snapshot();
    const again = mod.create({ settings, saved: snap, random: createRandom(1) });
    assert.equal(again.score, g.score, name);
    if (snap.f) assert.equal(again.state.f.x, snap.f.x, name);
  }
});
