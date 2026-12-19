import { clamp, lerp, text, wrapAngle } from "../../platform/draw.js";

// Shared side-view flight model, terrain generators, effects and drawing for the flight games.
// World units are metres, x runs right, y is altitude (up). Pitch is the nose angle in radians (up positive).
export const W = 800;
export const H = 480;
export const G = 9.81;

// Raw aircraft table. `stall` = 1 g stall speed (m/s), `top` = level top speed at full power,
// `thrust` = static thrust acceleration (m/s^2), `glide` = best lift/drag ratio,
// `maxSink` = vertical speed the gear can absorb, `hp` = structural toughness.
const RAW = {
  light: { label: "Light prop", stall: 28, top: 75, thrust: 4.2, glide: 8, pitchRate: 1.1, maxSink: 4.2, hp: 100, pax: 4, fuel: 100, burn: 0.55, vRot: 31, vApp: 38, cruise: 55, cruiseAlt: 500, runway: 900, size: 34, boostMul: 1.15, jet: false, color: "#f8fafc", accent: "#ef4444", shape: { fus: 1, wing: 0.34, tail: 0.3, engines: 0 } },
  airliner: { label: "Jet airliner", stall: 62, top: 250, thrust: 3.2, glide: 12, pitchRate: 0.55, maxSink: 3.4, hp: 180, pax: 180, fuel: 100, burn: 0.35, vRot: 72, vApp: 80, cruise: 170, cruiseAlt: 1200, runway: 2400, size: 56, boostMul: 1.1, jet: true, color: "#e2e8f0", accent: "#2563eb", shape: { fus: 1.1, wing: 0.3, tail: 0.28, engines: 1 } },
  fighter: { label: "Fighter jet", stall: 52, top: 330, thrust: 9, glide: 6, pitchRate: 1.6, maxSink: 5.5, hp: 90, pax: 1, fuel: 100, burn: 0.8, vRot: 64, vApp: 72, cruise: 230, cruiseAlt: 1500, runway: 1500, size: 38, boostMul: 1.7, jet: true, color: "#94a3b8", accent: "#f59e0b", shape: { fus: 1, wing: 0.22, tail: 0.24, engines: 0, delta: true } },
  cargo: { label: "Cargo hauler", stall: 55, top: 190, thrust: 2.6, glide: 9, pitchRate: 0.5, maxSink: 3.8, hp: 220, pax: 6, fuel: 100, burn: 0.4, vRot: 66, vApp: 70, cruise: 130, cruiseAlt: 900, runway: 2000, size: 58, boostMul: 1.1, jet: false, color: "#d4d4d8", accent: "#16a34a", shape: { fus: 1.15, wing: 0.36, tail: 0.34, engines: 1, high: true } },
  glider: { label: "Motor glider", stall: 19, top: 60, thrust: 0.9, glide: 24, pitchRate: 0.9, maxSink: 3, hp: 70, pax: 2, fuel: 100, burn: 0.3, vRot: 21, vApp: 26, cruise: 38, cruiseAlt: 350, runway: 600, size: 36, boostMul: 1.1, jet: false, color: "#fef9c3", accent: "#0ea5e9", shape: { fus: 0.9, wing: 0.55, tail: 0.28, engines: 0 } },
};

// Derived coefficients: liftK from the stall speed, c0 from top speed, c1 from the glide ratio.
export const AIRCRAFT = Object.fromEntries(
  Object.entries(RAW).map(([id, a]) => {
    const clMax = 1.4, aStall = 0.27, c0 = a.thrust / (a.top * a.top);
    return [id, { id, ...a, clMax, aStall, gear: 5, belly: 2, tailStrike: 0.3, liftK: G / (a.stall * a.stall * clMax), c0, c1: 1 / (4 * a.glide * a.glide * c0) }];
  })
);
export const AIRCRAFT_OPTIONS = Object.values(AIRCRAFT).map((a) => ({ value: a.id, label: a.label }));
export const getAircraft = (id) => AIRCRAFT[id] ?? AIRCRAFT.light;

export const knots = (ms) => ms * 1.944;
export const stallSpeed = (ac, flaps = 0) => ac.stall / Math.sqrt(1 + 0.3 * flaps);

// Lift coefficient vs angle of attack with a stall break and post-stall flat-plate behaviour.
export function liftCoef(aoa, clMax, aStall) {
  const a = Math.abs(aoa), sign = Math.sign(aoa);
  if (a <= aStall) return (clMax / aStall) * aoa;
  return sign * clMax * Math.max(0.2, 1 - (a - aStall) / 0.25) * Math.max(0, Math.cos(a));
}

// Weather presets shared by games: steady horizontal wind (m/s, + = tailwind) and turbulence 0..1.
export const WEATHER = {
  clear: { label: "Clear", wind: 0, turbulence: 0, theme: "day" },
  windy: { label: "Windy", wind: -9, turbulence: 0.25, theme: "day" },
  turbulent: { label: "Turbulent", wind: 6, turbulence: 0.7, theme: "dusk" },
  storm: { label: "Storm", wind: -14, turbulence: 1, theme: "storm" },
};
export const WEATHER_OPTIONS = Object.entries(WEATHER).map(([value, w]) => ({ value, label: w.label }));
export const getWeather = (id) => WEATHER[id] ?? WEATHER.clear;

// Deterministic vertical gust (m/s) from time + seed.
export function gustAt(t, turbulence, seed = 0) {
  if (!turbulence) return 0;
  return turbulence * 3.2 * (Math.sin(t * 1.3 + seed) * 0.6 + Math.sin(t * 2.9 + seed * 1.7) * 0.3 + Math.sin(t * 5.3 + seed * 0.4) * 0.1);
}

const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const smooth = (t) => t * t * (3 - 2 * t);

// Terrain from plain parameters (so it can live in a snapshot): { kind, seed, runways:[{x0,x1,y?,blend?}], platforms:[{x0,x1,y,surface}] }.
export function createTerrain({ kind = "plains", seed = 1, runways = [], platforms = [] } = {}) {
  const ph = [0, 1, 2, 3].map((i) => hash(seed + i) * 6.283);
  const waterLevel = kind === "ocean" || kind === "sea" ? 0 : null;
  const raw = (x) => {
    switch (kind) {
      case "flat": return 4;
      case "sea": return -30 + 2 * Math.sin(x / 70 + ph[0]);
      case "hills": return 90 + 70 * Math.sin(x / 1100 + ph[0]) + 35 * Math.sin(x / 420 + ph[1]) + 12 * Math.sin(x / 150 + ph[2]);
      case "mountains": {
        const ridge = 1 - Math.abs(Math.sin(x / 2300 + ph[0]));
        return Math.max(20, 1050 * Math.pow(ridge, 1.4) + 150 * Math.sin(x / 760 + ph[1]) + 55 * Math.sin(x / 240 + ph[2]));
      }
      case "ocean": return -40 + 260 * Math.max(0, Math.sin(x / 3700 + ph[0]) * Math.sin(x / 1300 + ph[1]) - 0.55) + 6 * Math.sin(x / 90 + ph[2]);
      case "city": {
        const cell = Math.floor(x / 55), r = hash(cell + seed * 7);
        return r > 0.3 && x / 55 - cell < 0.82 ? 25 + (r - 0.3) * 260 * r : 4;
      }
      default: return 30 + 22 * Math.sin(x / 900 + ph[0]) + 12 * Math.sin(x / 330 + ph[1]) + 4 * Math.sin(x / 90 + ph[2]);
    }
  };
  const rws = runways.map((r) => ({ blend: 450, ...r, y: r.y ?? Math.max(kind === "ocean" ? 6 : 0, raw((r.x0 + r.x1) / 2)) }));
  const height = (x) => {
    for (const p of platforms) if (x >= p.x0 && x <= p.x1) return p.y;
    let h = raw(x);
    for (const r of rws) {
      if (x >= r.x0 && x <= r.x1) return r.y;
      const d = x < r.x0 ? r.x0 - x : x - r.x1;
      if (d < r.blend) h = lerp(r.y, h, smooth(d / r.blend)) ;
    }
    return h;
  };
  const floorAt = (x) => (waterLevel === null ? height(x) : Math.max(height(x), waterLevel));
  const surfaceAt = (x) => {
    for (const p of platforms) if (x >= p.x0 && x <= p.x1) return p.surface ?? "deck";
    for (const r of rws) if (x >= r.x0 && x <= r.x1) return r.surface ?? "runway";
    if (waterLevel !== null && height(x) <= waterLevel) return "water";
    return kind === "city" && height(x) > 10 ? "building" : "ground";
  };
  const slopeAt = (x) => (floorAt(x + 3) - floorAt(x - 3)) / 6;
  return { kind, seed, runways: rws, platforms, waterLevel, height, floorAt, surfaceAt, slopeAt };
}

// ---- Flight state and physics -------------------------------------------------------------------
export function createFlight(ac, { x = 0, y = 0, speed = 0, pitch = 0, throttle = 0, fuelFrac = 1, gearDown = true, onGround = false } = {}) {
  return {
    x, y, vx: speed * Math.cos(pitch), vy: speed * Math.sin(pitch), pitch, throttle, fuel: ac.fuel * fuelFrac,
    hp: ac.hp, onGround, gearDown, gearOk: true, flaps: 0, flapsTarget: 0, stalled: false, crashed: false, stopped: false,
    airTime: onGround ? 0 : 1, t: 0, roll: 0, rollTarget: 0, rollStart: 0,
    engine: 1, liftMul: 1, control: 1, dragMul: 1, pitchBias: 0, fuelLeak: 1, onFire: false, flameout: false,
  };
}

// ---- Restore helpers: `saved` is untrusted JSON (any object up to 24 KB), so every game validates it before use ----
export const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
export const finite = (v, def, lo = -Infinity, hi = Infinity) => (typeof v === "number" && Number.isFinite(v) ? clamp(v, lo, hi) : def);
export const oneOf = (v, list, def) => (list.includes(v) ? v : def);
export const str = (v, def = "", max = 80) => (typeof v === "string" ? v.slice(0, max) : def);
export const list = (v, max, fn) => (Array.isArray(v) ? v.slice(0, max).map(fn).filter((x) => x !== null && x !== undefined) : []);
export const aircraftId = (saved, fallback) => (Object.hasOwn(AIRCRAFT, saved) ? saved : getAircraft(fallback).id);

const FLIGHT_NUM = { throttle: [0, 1, 0], flaps: [0, 1, 0], flapsTarget: [0, 1, 0], airTime: [0, 1e7, 0], t: [0, 1e7, 0], roll: [-1e4, 1e4, 0], rollTarget: [-1e4, 1e4, 0], rollStart: [-1e4, 1e4, 0], engine: [0, 1, 1], liftMul: [0.05, 2, 1], control: [0.05, 2, 1], dragMul: [0.5, 6, 1], pitchBias: [-1, 1, 0], fuelLeak: [1, 30, 1] };
const FLIGHT_BOOL = ["onGround", "gearDown", "gearOk", "stalled", "crashed", "stopped", "onFire", "flameout", "wingLost"];

// Validated copy of a saved flight state, or null when the core fields (x, y, vx, vy, pitch, fuel, hp) are not finite numbers.
export function sanitizeFlight(raw, ac) {
  if (!isObj(raw)) return null;
  for (const k of ["x", "y", "vx", "vy", "pitch", "fuel", "hp"]) if (typeof raw[k] !== "number" || !Number.isFinite(raw[k])) return null;
  const f = createFlight(ac, {});
  f.x = clamp(raw.x, -1e7, 1e7); f.y = clamp(raw.y, -2000, 60000);
  f.vx = clamp(raw.vx, -1500, 1500); f.vy = clamp(raw.vy, -1500, 1500);
  f.pitch = wrapAngle(clamp(raw.pitch, -100, 100));
  f.fuel = clamp(raw.fuel, 0, ac.fuel); f.hp = clamp(raw.hp, 0, ac.hp);
  for (const [k, [lo, hi, def]] of Object.entries(FLIGHT_NUM)) f[k] = finite(raw[k], def, lo, hi);
  for (const k of FLIGHT_BOOL) if (typeof raw[k] === "boolean") f[k] = raw[k];
  f.airTime = f.onGround ? 0 : Math.max(f.airTime, 0);
  return f;
}

// Validated terrain definition ({ kind, seed, runways, platforms }) or null.
export function sanitizeTerrainDef(raw, kinds, { minRunways = 0 } = {}) {
  if (!isObj(raw) || !kinds.includes(raw.kind) || typeof raw.seed !== "number" || !Number.isFinite(raw.seed)) return null;
  const surf = ["runway", "ground", "deck"];
  const runways = list(raw.runways, 8, (r) => (isObj(r) && Number.isFinite(r.x0) && Number.isFinite(r.x1) && r.x1 > r.x0 + 10 && Math.abs(r.x0) < 1e7 && Math.abs(r.x1) < 1e7
    ? { x0: r.x0, x1: r.x1, ...(Number.isFinite(r.y) ? { y: clamp(r.y, -100, 3000) } : {}), ...(surf.includes(r.surface) ? { surface: r.surface } : {}), name: str(r.name, "Strip", 24) } : null));
  const platforms = list(raw.platforms, 4, (p) => (isObj(p) && Number.isFinite(p.x0) && Number.isFinite(p.x1) && p.x1 > p.x0 + 10 && Number.isFinite(p.y) && Math.abs(p.x0) < 1e7 && Math.abs(p.x1) < 1e7
    ? { x0: p.x0, x1: p.x1, y: clamp(p.y, -100, 3000), surface: oneOf(p.surface, surf, "deck") } : null));
  if (runways.length < minRunways) return null;
  return { kind: raw.kind, seed: clamp(raw.seed, -1e9, 1e9), runways, platforms };
}

export const toggleGear = (f) => { if (f.gearOk && !f.onGround) f.gearDown = !f.gearDown; return f.gearDown; };
export const cycleFlaps = (f) => { f.flapsTarget = f.flapsTarget >= 1 ? 0 : f.flapsTarget + 0.5; return f.flapsTarget; };
// Start a barrel roll (full 360, dir +-1) or an inverted flip (half roll) when idle.
export function startRoll(f, dir = 1, full = true) {
  if (f.onGround || Math.abs(f.rollTarget - f.roll) > 1e-6) return false;
  f.rollStart = f.roll;
  f.rollTarget = f.roll + dir * (full ? Math.PI * 2 : Math.PI);
  return true;
}
export const airspeed = (f, wind = 0) => Math.hypot(f.vx - wind, f.vy);
export const speedOf = (f) => Math.hypot(f.vx, f.vy);
export const agl = (f, terrain) => (terrain ? f.y - terrain.floorAt(f.x) : f.y);

const approach = (v, target, step) => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));

// Advance one step. ctl: { pitch -1..1, throttle -1..1 (rate) | throttleSet 0..1, boost, brake, arrest }.
// env: { terrain, wind, turbulence, seed }. Returns the list of events { type: 'touchdown'|'crash'|'stopped'|'roll'|'flameout'|'stall' ... }.
export function stepFlight(f, ac, dt, ctl = {}, env = {}) {
  const events = [];
  if (f.crashed) return events;
  const terrain = env.terrain;
  f.t += dt;
  if (typeof ctl.throttleSet === "number") f.throttle = clamp(ctl.throttleSet, 0, 1);
  else f.throttle = clamp(f.throttle + (ctl.throttle ?? 0) * 0.45 * dt, 0, 1);
  f.flaps = approach(f.flaps, f.flapsTarget, 0.5 * dt);

  // Roll animation (side-view barrel roll / inverted flip).
  if (f.rollTarget !== f.roll) {
    f.roll = approach(f.roll, f.rollTarget, 4 * dt);
    if (f.roll === f.rollTarget) {
      if (Math.abs(f.rollTarget - f.rollStart) > Math.PI * 1.5) events.push({ type: "roll", dir: Math.sign(f.rollTarget - f.rollStart) });
      const turns = Math.floor(f.roll / (Math.PI * 2)) * Math.PI * 2;
      f.roll -= turns; f.rollTarget -= turns; f.rollStart -= turns;
    }
  }
  const rollK = Math.cos(f.roll);

  // Power and fuel.
  const boosting = !!ctl.boost && f.fuel > 0 && ac.boostMul > 1;
  const power = f.fuel > 0 ? f.throttle * f.engine * (boosting ? ac.boostMul : 1) : 0;
  if (f.fuel > 0) f.fuel = Math.max(0, f.fuel - ac.burn * (f.throttle + 0.04) * (boosting ? 2.5 : 1) * f.fuelLeak * dt);
  if (f.fuel <= 0 && !f.flameout) { f.flameout = true; events.push({ type: "flameout" }); }

  // Aerodynamics relative to the moving air mass.
  const wind = env.wind ?? 0;
  const gust = gustAt(f.t, env.turbulence ?? 0, env.seed ?? 0);
  const vrx = f.vx - wind, vry = f.vy - gust;
  const v = Math.max(1, Math.hypot(vrx, vry));
  const gam = Math.atan2(vry, vrx);
  const aoa = wrapAngle(f.pitch - gam);
  const clMax = ac.clMax * (1 + 0.3 * f.flaps);
  const stallEff = stallSpeed(ac, f.flaps);
  const cl = liftCoef(aoa, clMax, ac.aStall) + (Math.abs(aoa) < ac.aStall ? 0.3 * f.flaps : 0);
  const airbrake = ctl.brake && !f.onGround ? 1 : 0;
  const lift = ac.liftK * v * v * cl * f.liftMul * rollK * (1 - 0.1 * airbrake);
  const dragK = ac.c0 * (1 + 1.1 * f.flaps + (f.gearDown ? 0.3 : 0) + 1.3 * airbrake + (f.dragMul - 1));
  const sinA = Math.sin(aoa);
  const drag = dragK * v * v * (1 + 6 * sinA * sinA) + (ac.c1 * lift * lift) / (v * v);
  const thrustAcc = ac.thrust * power * Math.max(0.55, 1 - Math.max(0, f.y) / 14000);
  const ax = thrustAcc * Math.cos(f.pitch) - (lift * vry) / v - (drag * vrx) / v;
  const ay = thrustAcc * Math.sin(f.pitch) + (lift * vrx) / v - (drag * vry) / v - G;

  // Pitch dynamics: stick input, trim-hold when released, stall nose-drop.
  const auth = clamp(v / ac.stall, 0.2, 1.3) * f.control;
  let rate;
  const wasStalled = f.stalled;
  if (!f.onGround) {
    f.stalled = wasStalled ? !(v > stallEff * 1.05 && Math.abs(aoa) < ac.aStall) : v < stallEff * 0.9 || Math.abs(aoa) > ac.aStall * 1.15;
    if (f.stalled && !wasStalled) events.push({ type: "stall" });
  } else f.stalled = false;
  if (f.onGround) {
    const slope = terrain ? Math.atan(terrain.slopeAt(f.x)) : 0;
    const spd = Math.hypot(f.vx, f.vy);
    const rot = clamp((spd - ac.vRot * 0.5) / (ac.vRot * 0.5), 0, 1);
    rate = (ctl.pitch ?? 0) > 0 ? ctl.pitch * ac.pitchRate * rot * f.control : (slope - f.pitch) * 2;
  } else if (ctl.pitch) {
    rate = ctl.pitch * ac.pitchRate * auth;
  } else {
    const cl1g = G / (ac.liftK * v * v * Math.max(0.2, f.liftMul));
    const aoaTrim = clamp(((rollK < 0 ? -cl1g : cl1g) - 0.3 * f.flaps) / (clMax / ac.aStall), -ac.aStall * 0.9, ac.aStall * 0.9);
    rate = wrapAngle(gam + aoaTrim - f.pitch) * 1.2 * clamp(v / ac.stall, 0.3, 1.5);
  }
  if (f.stalled) rate += -0.9 + (ctl.pitch ?? 0) * 0.3 * f.control;
  rate += f.pitchBias;
  f.pitch = wrapAngle(f.pitch + rate * dt);

  f.vx += ax * dt;
  f.vy += ay * dt;
  f.x += f.vx * dt;
  f.y += f.vy * dt;
  f.airTime = f.onGround ? 0 : f.airTime + dt;

  if (terrain) resolveGround(f, ac, dt, ctl, terrain, events);
  if (f.hp <= 0 && !f.crashed) crash(f, events, "structural failure");
  return events;
}

function crash(f, events, cause) {
  f.crashed = true; f.hp = 0;
  events.push({ type: "crash", x: f.x, y: f.y, speed: Math.hypot(f.vx, f.vy), cause });
  f.vx = 0; f.vy = 0; f.throttle = 0;
}

function resolveGround(f, ac, dt, ctl, terrain, events) {
  const surface = terrain.surfaceAt(f.x);
  const floor = terrain.floorAt(f.x);
  const clearance = f.gearDown ? ac.gear : ac.belly;
  if (f.y - clearance > floor) { f.onGround = false; return; }
  const theta = surface === "water" ? 0 : Math.atan(terrain.slopeAt(f.x));
  const nx = -Math.sin(theta), ny = Math.cos(theta);
  const vn = -(f.vx * nx + f.vy * ny);
  const speed = Math.hypot(f.vx, f.vy);
  const tilt = f.pitch - theta;
  const freshTouch = !f.onGround;
  if (freshTouch || vn > 0.6) {
    let eff = Math.max(0, vn);
    if (tilt > ac.tailStrike) eff += (tilt - ac.tailStrike) * 20;
    if (tilt < -0.12) eff += (-0.12 - tilt) * 25;
    if (surface === "water" && f.gearDown) eff += 3;
    const limit = (f.gearDown ? ac.maxSink : ac.maxSink * 0.55) * (surface === "ground" ? 0.85 : surface === "water" ? 0.8 : 1);
    const damage = Math.max(0, eff - limit) * 14;
    if (damage > 0) f.hp -= damage;
    if (freshTouch && f.airTime > 0.25) events.push({ type: "touchdown", vn, speed, damage, surface, tilt, gearDown: f.gearDown, x: f.x, y: f.y, flaps: f.flaps });
    if (damage > 0) f.vx *= Math.max(0.25, 1 - damage / 120);
  }
  if (f.hp <= 0) { crash(f, events, "impact"); f.y = floor + clearance; return; }
  // Ride along the surface.
  const vt = f.vx * Math.cos(theta) + f.vy * Math.sin(theta);
  const spdT = Math.max(0, vt);
  let mu = surface === "runway" || surface === "deck" ? 0.03 : surface === "water" ? 1.4 : surface === "building" ? 0.6 : 0.2;
  if (!f.gearDown && surface !== "water") { mu += 0.35; f.hp -= 4 * (speed / 40) * dt; }
  if (ctl.brake && f.gearDown && surface !== "water") mu += 0.5;
  if (ctl.arrest) mu += 3.2;
  let next = Math.max(0, spdT - mu * G * dt);
  if (vt < 0) next = vt;
  f.vx = next * Math.cos(theta);
  f.vy = next * Math.sin(theta);
  f.y = floor + clearance;
  f.onGround = true;
  if (f.hp <= 0) { crash(f, events, "scraping"); return; }
  // A dead engine / empty tank cannot be "throttled up", so only a powered engine with the lever forward blocks stopping.
  const thrusting = f.fuel > 0 && f.engine > 0.05 && f.throttle >= 0.15;
  if (next < 0.8 && !thrusting) {
    if (!f.stopped) { f.stopped = true; events.push({ type: "stopped", x: f.x, surface }); }
  } else if (next > 3) f.stopped = false;
}

// ---- Camera and drawing ---------------------------------------------------------------------------
export function cameraFor(f, terrain, scale = 0.6) {
  const ground = terrain ? (terrain.floorAt(f.x - 120) + terrain.floorAt(f.x) + terrain.floorAt(f.x + 120)) / 3 : 0;
  const x = f.x + clamp(f.vx * 0.3, -90 / scale, 90 / scale);
  const y = Math.min(f.y, ground + (H / 2 - 70) / scale);
  return { x, y, s: scale };
}
export const toScreen = (cam, x, y) => ({ x: W / 2 + (x - cam.x) * cam.s, y: H / 2 - (y - cam.y) * cam.s });

const SKY = {
  day: ["#38bdf8", "#bae6fd", "#4b5563"],
  dusk: ["#7c3aed", "#fb923c", "#3f3f46"],
  night: ["#020617", "#1e293b", "#27272a"],
  storm: ["#334155", "#64748b", "#374151"],
};
const GROUND = { sea: "#0e7490", plains: "#3f7d3a", hills: "#4d7c0f", mountains: "#6b7280", ocean: "#65a30d", city: "#52525b", flat: "#4d7c0f" };

export function drawWorld(ctx, cam, terrain, { theme = "day", t = 0 } = {}) {
  const [top, bottom] = SKY[theme] ?? SKY.day;
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, top);
  grad.addColorStop(1, bottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  // Parallax: distant ridges, then clouds.
  ctx.fillStyle = theme === "night" ? "#0f172a" : "rgba(71,85,105,0.45)";
  ctx.beginPath();
  ctx.moveTo(0, H);
  const baseY = H / 2 + (cam.y * 0.12 + 120) * 0.6 + 60;
  for (let sx = 0; sx <= W; sx += 16) {
    const wx = cam.x * 0.12 + sx;
    ctx.lineTo(sx, Math.min(H, baseY - 40 * Math.sin(wx / 140) - 25 * Math.sin(wx / 53)));
  }
  ctx.lineTo(W, H);
  ctx.fill();
  ctx.fillStyle = theme === "night" ? "rgba(148,163,184,0.18)" : theme === "storm" ? "rgba(30,41,59,0.55)" : "rgba(255,255,255,0.7)";
  for (let i = 0; i < 9; i++) {
    const wx = ((i * 331 - cam.x * 0.45) % 3000 + 3000) % 3000 - 300;
    const wy = 70 + ((i * 97) % 5) * 45 - cam.y * 0.2 * 0.5;
    ctx.beginPath();
    ctx.ellipse(wx, wy, 50 + (i % 3) * 18, 13 + (i % 2) * 5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  if (!terrain) return;
  const ground = GROUND[terrain.kind] ?? GROUND.plains;
  const step = 6;
  ctx.fillStyle = terrain.kind === "mountains" ? "#78716c" : ground;
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let sx = 0; sx <= W + step; sx += step) {
    const wx = cam.x + (sx - W / 2) / cam.s;
    ctx.lineTo(sx, H / 2 - (terrain.height(wx) - cam.y) * cam.s);
  }
  ctx.lineTo(W + step, H);
  ctx.fill();
  if (terrain.kind === "mountains") {
    ctx.fillStyle = "#f1f5f9";
    for (let sx = 0; sx <= W; sx += step) {
      const wx = cam.x + (sx - W / 2) / cam.s, h = terrain.height(wx);
      if (h > 780) ctx.fillRect(sx, H / 2 - (h - cam.y) * cam.s, step, Math.min(40, (h - 780) * cam.s));
    }
  }
  if (terrain.waterLevel !== null) {
    const wy = H / 2 - (terrain.waterLevel - cam.y) * cam.s;
    ctx.fillStyle = "rgba(14,116,144,0.82)";
    ctx.fillRect(0, wy, W, H - wy);
    ctx.strokeStyle = "rgba(186,230,253,0.7)";
    ctx.beginPath();
    for (let sx = 0; sx <= W; sx += 8) {
      const yy = wy + 2 * Math.sin((sx + cam.x * cam.s) / 18 + t * 2);
      sx === 0 ? ctx.moveTo(sx, yy) : ctx.lineTo(sx, yy);
    }
    ctx.stroke();
  }
  for (const r of terrain.runways) {
    const a = toScreen(cam, r.x0, r.y), b = toScreen(cam, r.x1, r.y);
    if (b.x < -20 || a.x > W + 20) continue;
    if (r.surface === "ground") {
      ctx.fillStyle = "#86efac";
      ctx.fillRect(a.x, a.y - 2, b.x - a.x, 4);
      continue;
    }
    ctx.fillStyle = "#1f2937";
    ctx.fillRect(a.x, a.y - 2, b.x - a.x, 4);
    ctx.fillStyle = "#f8fafc";
    for (let wx = r.x0 + 40; wx < r.x1 - 40; wx += 120) {
      const p = toScreen(cam, wx, r.y);
      if (p.x > -10 && p.x < W + 10) ctx.fillRect(p.x, p.y - 1, 40 * cam.s, 2);
    }
    ctx.fillStyle = "#fbbf24";
    ctx.fillRect(a.x, a.y - 12, 2, 10);
    ctx.fillRect(b.x - 2, b.y - 12, 2, 10);
  }
  for (const p of terrain.platforms) {
    const a = toScreen(cam, p.x0, p.y), b = toScreen(cam, p.x1, p.y);
    if (b.x < -20 || a.x > W + 20) continue;
    ctx.fillStyle = "#64748b";
    ctx.fillRect(a.x, a.y, b.x - a.x, Math.max(6, p.y * cam.s));
    ctx.fillStyle = "#334155";
    ctx.fillRect(a.x, a.y - 2, b.x - a.x, 3);
    ctx.fillStyle = "#facc15";
    for (let i = 1; i <= 3; i++) ctx.fillRect(a.x + (b.x - a.x) * (0.1 + i * 0.05), a.y - 3, 2, 3);
  }
}

// Sprite is drawn nose-right; (x,y) is the aircraft centre; wheels hang gear*scale px below it.
export function drawAircraft(ctx, f, ac, cam) {
  const p = toScreen(cam, f.x, f.y);
  if (p.x < -80 || p.x > W + 80 || p.y < -80 || p.y > H + 80) return;
  const L = ac.size, sh = ac.shape;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(-f.pitch);
  ctx.scale(1, Math.cos(f.roll) || 0.02);
  if (f.gearDown && f.gearOk) {
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 2;
    const gl = ac.gear * cam.s + L * 0.08;
    ctx.beginPath();
    ctx.moveTo(L * 0.12, L * 0.05); ctx.lineTo(L * 0.12, gl);
    ctx.moveTo(-L * 0.12, L * 0.05); ctx.lineTo(-L * 0.12, gl);
    ctx.stroke();
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(L * 0.12 - 3, gl - 1, 6, 4);
    ctx.fillRect(-L * 0.12 - 3, gl - 1, 6, 4);
  }
  if (f.throttle > 0.05 && f.fuel > 0 && f.engine > 0.2) {
    ctx.fillStyle = f.throttle > 0.9 ? "#fde047" : "#fb923c";
    ctx.beginPath();
    ctx.moveTo(-L * 0.5, -2);
    ctx.lineTo(-L * (0.5 + 0.25 * f.throttle * (0.8 + 0.2 * Math.sin(f.t * 60))), 0);
    ctx.lineTo(-L * 0.5, 2);
    ctx.fill();
  }
  // Tail fin
  ctx.fillStyle = ac.accent;
  ctx.beginPath();
  ctx.moveTo(-L * 0.5, -1);
  ctx.lineTo(-L * 0.5, -L * sh.tail);
  ctx.lineTo(-L * 0.36, -L * sh.tail * 0.85);
  ctx.lineTo(-L * 0.3, -1);
  ctx.fill();
  // Fuselage
  ctx.fillStyle = ac.color;
  ctx.beginPath();
  ctx.ellipse(0, 0, L * 0.5, L * 0.08 * sh.fus, 0, 0, Math.PI * 2);
  ctx.fill();
  // Wing (hidden when torn off)
  if (!f.wingLost) {
    ctx.fillStyle = f.liftMul < 0.9 ? "#fca5a5" : ac.color;
    ctx.strokeStyle = "rgba(15,23,42,0.5)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (sh.delta) { ctx.moveTo(L * 0.1, 0); ctx.lineTo(-L * 0.42, L * 0.2); ctx.lineTo(-L * 0.4, 0); }
    else if (sh.high) { ctx.moveTo(L * 0.18, -L * 0.07); ctx.lineTo(-L * 0.12, -L * 0.07); ctx.lineTo(-L * 0.22, L * 0.1 * sh.wing / 0.34); ctx.lineTo(L * 0.05, L * 0.05); }
    else { ctx.moveTo(L * 0.16, L * 0.02); ctx.lineTo(-L * 0.1, L * 0.02); ctx.lineTo(-L * 0.2, L * sh.wing * 0.4); ctx.lineTo(L * 0.02, L * sh.wing * 0.3); }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  if (sh.engines) { ctx.fillStyle = "#475569"; ctx.fillRect(L * 0.0, L * 0.1, L * 0.16, L * 0.06); }
  ctx.fillStyle = "#0ea5e9";
  ctx.beginPath();
  ctx.ellipse(L * 0.3, -L * 0.03, L * 0.09, L * 0.04, 0, 0, Math.PI * 2);
  ctx.fill();
  if (f.onFire) {
    ctx.fillStyle = Math.sin(f.t * 40) > 0 ? "#f97316" : "#fde047";
    ctx.beginPath();
    ctx.ellipse(L * 0.02, L * 0.14, L * 0.06, L * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// Compact cockpit panel: speed / altitude / vertical speed, throttle, fuel, attitude ball and warnings.
export function drawInstruments(ctx, f, ac, { agl: aglValue = f.y, extra = [] } = {}) {
  const x = 10, y = H - 78;
  ctx.fillStyle = "rgba(2,6,23,0.62)";
  ctx.fillRect(x, y, 214, 68);
  text(ctx, `SPD ${Math.round(knots(Math.hypot(f.vx, f.vy)))} kt`, x + 8, y + 18, { size: 12, color: "#e2e8f0" });
  text(ctx, `ALT ${Math.round(f.y)} m`, x + 8, y + 34, { size: 12, color: "#e2e8f0" });
  text(ctx, `AGL ${Math.round(aglValue)} m`, x + 8, y + 50, { size: 12, color: aglValue < 60 ? "#fbbf24" : "#e2e8f0" });
  text(ctx, `V/S ${Math.round(f.vy)} m/s`, x + 8, y + 64, { size: 11, color: f.vy < -8 ? "#f87171" : "#94a3b8" });
  ctx.fillStyle = "#334155";
  ctx.fillRect(x + 108, y + 8, 10, 52);
  ctx.fillStyle = "#38bdf8";
  ctx.fillRect(x + 108, y + 60 - 52 * f.throttle, 10, 52 * f.throttle);
  ctx.fillStyle = "#334155";
  ctx.fillRect(x + 124, y + 8, 10, 52);
  const fr = f.fuel / ac.fuel;
  ctx.fillStyle = fr < 0.2 ? "#ef4444" : "#4ade80";
  ctx.fillRect(x + 124, y + 60 - 52 * fr, 10, 52 * fr);
  text(ctx, "T", x + 109, y + 66, { size: 9, color: "#94a3b8" });
  text(ctx, "F", x + 125, y + 66, { size: 9, color: "#94a3b8" });
  // Attitude ball
  const cx = x + 176, cy = y + 34;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, 24, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(0);
  const off = clamp(f.pitch, -1.2, 1.2) * 24;
  ctx.fillStyle = "#0ea5e9";
  ctx.fillRect(-30, -30 + off, 60, 30);
  ctx.fillStyle = "#92400e";
  ctx.fillRect(-30, off, 60, 30);
  ctx.restore();
  ctx.strokeStyle = "#f8fafc";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 12, cy); ctx.lineTo(cx + 12, cy);
  ctx.stroke();
  const flags = [];
  if (f.stalled || (!f.onGround && Math.hypot(f.vx, f.vy) < stallSpeed(ac, f.flaps) * 1.1)) flags.push(["STALL", "#ef4444"]);
  if (!f.onGround && aglValue < 150 && f.vy < -10) flags.push(["PULL UP", "#f97316"]);
  if (f.fuel <= 0) flags.push(["NO FUEL", "#ef4444"]);
  else if (f.fuel / ac.fuel < 0.15) flags.push(["LOW FUEL", "#fbbf24"]);
  if (f.onFire) flags.push(["ENGINE FIRE", "#f97316"]);
  for (const e of extra) flags.push(e);
  flags.push([`GEAR ${f.gearOk ? (f.gearDown ? "DOWN" : "UP") : "JAMMED"}  FLAPS ${Math.round(f.flaps * 100)}%`, "#94a3b8"]);
  flags.forEach(([msg, color], i) => text(ctx, msg, 10, y - 6 - i * 15, { size: 12, color }));
}

export const flightHud = (f, ac) => [
  { label: "Speed", value: `${Math.round(knots(Math.hypot(f.vx, f.vy)))} kt` },
  { label: "Altitude", value: `${Math.round(f.y)} m` },
  { label: "Throttle", value: `${Math.round(f.throttle * 100)}%` },
  { label: "Fuel", value: `${Math.round((f.fuel / ac.fuel) * 100)}%` },
  { label: "Structure", value: `${Math.max(0, Math.round((f.hp / ac.hp) * 100))}%` },
];

export function readControls(input = {}) {
  const d = input.down ?? {}, p = input.pressed ?? {};
  return {
    pitch: (d.up ? 1 : 0) - (d.down ? 1 : 0), throttle: (d.right ? 1 : 0) - (d.left ? 1 : 0),
    boost: !!d.boost, brake: !!d.brake, action: !!d.action, extra: !!d.extra, extra2: !!d.extra2,
    actionPressed: !!p.action, extraPressed: !!p.extra, extra2Pressed: !!p.extra2,
  };
}

// ---- Effects (world-space particles, not part of saved state) --------------------------------------
export function createFx(max = 500) {
  const list = [];
  return {
    list,
    spawn(p) { if (list.length >= max) list.shift(); list.push({ age: 0, grav: 0, size: 3, rot: 0, spin: 0, grow: 0, kind: "rect", ...p }); },
    burst(x, y, n, o = {}, rand = Math.random) {
      for (let i = 0; i < n; i++) {
        const a = rand() * Math.PI * 2, sp = (o.speed ?? 60) * (0.3 + rand() * 0.7);
        this.spawn({ x, y, vx: Math.cos(a) * sp + (o.vx ?? 0), vy: Math.sin(a) * sp + (o.vy ?? 0), life: (o.life ?? 1) * (0.6 + rand() * 0.7), size: (o.size ?? 4) * (0.6 + rand() * 0.8), color: o.color ?? "#fb923c", grav: o.grav ?? 0, grow: o.grow ?? 0, kind: o.kind ?? "rect", spin: (rand() - 0.5) * 10 });
      }
    },
    update(dt) {
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        p.age += dt;
        if (p.age >= p.life) { list.splice(i, 1); continue; }
        p.vy -= p.grav * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.spin * dt; p.size += p.grow * dt;
      }
    },
    draw(ctx, cam) {
      for (const p of list) {
        const s = toScreen(cam, p.x, p.y);
        ctx.globalAlpha = Math.max(0, 1 - p.age / p.life) * (p.kind === "smoke" ? 0.6 : 1);
        ctx.fillStyle = p.color;
        if (p.kind === "smoke" || p.kind === "fire") { ctx.beginPath(); ctx.arc(s.x, s.y, Math.max(1, p.size), 0, Math.PI * 2); ctx.fill(); }
        else { ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(p.rot); ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); ctx.restore(); }
      }
      ctx.globalAlpha = 1;
    },
  };
}

export function explode(fx, x, y, rand = Math.random, power = 1) {
  fx.burst(x, y, Math.round(26 * power), { speed: 140 * power, life: 0.9, size: 7, color: "#f97316", kind: "fire", grow: 8 }, rand);
  fx.burst(x, y, Math.round(14 * power), { speed: 90 * power, life: 1.2, size: 6, color: "#fde047", kind: "fire", grow: 4 }, rand);
  fx.burst(x, y, Math.round(22 * power), { speed: 60 * power, life: 2.6, size: 8, color: "#1f2937", kind: "smoke", grow: 12, vy: 25 }, rand);
  fx.burst(x, y, Math.round(18 * power), { speed: 170 * power, life: 2.2, size: 7, color: "#cbd5e1", grav: 90, vy: 60 }, rand);
}
export const smokePuff = (fx, x, y, rand = Math.random, color = "#475569") => fx.burst(x, y, 1, { speed: 6, life: 1.6, size: 4, color, kind: "smoke", grow: 6, vy: 6 }, rand);
export function bannerText(ctx, msg, { y = 70, color = "#fff", size = 22 } = {}) {
  ctx.fillStyle = "rgba(2,6,23,0.55)";
  ctx.fillRect(W / 2 - 230, y - size - 4, 460, size + 14);
  text(ctx, msg, W / 2, y, { size, color, align: "center" });
}

// Closest runway ahead/behind helper shared by landing-oriented games.
export const runwayAt = (terrain, x) => terrain.runways.find((r) => x >= r.x0 && x <= r.x1) ?? null;
export const roundTo = (v, n = 0) => { const k = 10 ** n; return Math.round(v * k) / k; };

// Camera zoom that tightens as the aircraft nears the ground (pure function of state).
export const zoomFor = (aglValue, far = 0.6, near = 1.1) => lerp(near, far, clamp(aglValue / 350, 0, 1));
