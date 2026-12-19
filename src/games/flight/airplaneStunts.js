import { clamp, text, wrapAngle } from "../../platform/draw.js";
import { beep } from "../../platform/sound.js";
import {
  H, W, agl, bannerText, cameraFor, createFlight, createFx, createTerrain, drawAircraft, drawInstruments, drawWorld, explode, flightHud,
  AIRCRAFT, aircraftId, finite, getAircraft, isObj, list, oneOf, readControls, sanitizeFlight, sanitizeTerrainDef, smokePuff, startRoll, stepFlight, str, toScreen, zoomFor,
} from "./flightKit.js";

// Airplane Stunt Simulator: loops, barrel rolls, inverted flight, low flying, rings and bridges - chained into combos against a clock.
export const SCENES = { sea: { kind: "sea", label: "Open sea", theme: "day" }, valley: { kind: "hills", label: "Valley", theme: "dusk" }, mountains: { kind: "mountains", label: "Mountains", theme: "day" } };
export const DURATIONS = { 90: 90, 120: 120, 180: 180 };
export const RING_R = 55, BRIDGE_HALF = 120, COMBO_WINDOW = 6, MAX_MULT = 5;
export const POINTS = { ring: 100, bridge: 250, loop: 300, roll: 120, invertedPerSec: 30, lowPerSec: 25 };
const END_DELAY = 2;
// Barrel rolls pay combo-multiplied points, so they are limited to one per ROLL_COOLDOWN seconds (measured from the start of the roll).
export const ROLL_COOLDOWN = 4;

// Upper bound on points per second, summed over every source at its physical maximum (top multiplier, fastest loop / fastest course).
// The catalog's maxScorePerSecond must stay above this.
export function maxScoreRate() {
  const acs = Object.values(AIRCRAFT);
  const loopTime = Math.min(...acs.map((a) => (Math.PI * 2 * 0.97) / (a.pitchRate * 1.3)));
  const objectTime = Math.min(...acs.map((a) => spacingFor(a) / (a.top * a.boostMul)));
  return (POINTS.roll * MAX_MULT) / ROLL_COOLDOWN + (POINTS.loop * MAX_MULT) / loopTime + POINTS.invertedPerSec * MAX_MULT + POINTS.lowPerSec * MAX_MULT
    + (Math.max(POINTS.ring, POINTS.bridge) * MAX_MULT) / objectTime;
}

const hash = (n) => { const v = Math.sin(n * 91.7 + 17.3) * 43758.5453; return v - Math.floor(v); };
export const spacingFor = (ac) => clamp(Math.round(ac.cruise * 4), 650, 1000);
export const comboMultiplier = (combo) => clamp(1 + Math.floor(combo / 3), 1, MAX_MULT);

// Deterministic course object for index i (ring or bridge); pure function of seed + terrain.
export function courseObject(seed, i, terrain, ac) {
  const x = 900 + i * spacingFor(ac);
  if (i % 4 === 3) {
    let top = -Infinity;
    for (let dx = -BRIDGE_HALF; dx <= BRIDGE_HALF; dx += 20) top = Math.max(top, terrain.floorAt(x + dx));
    if (top + 85 <= 700) return { type: "bridge", i, x, deckY: Math.round(top + 85), floor: terrain.floorAt(x) };
  }
  const floor = terrain.floorAt(x);
  return { type: "ring", i, x, y: Math.round(floor + 70 + hash(seed + i) * 300), r: RING_R };
}

export function initState(settings, random) {
  const ac = getAircraft(settings.aircraft ?? "fighter");
  const scene = SCENES[settings.scene] ?? SCENES.sea;
  const seed = Math.floor(random() * 100000) + 1;
  const terrainDef = { kind: scene.kind, seed, runways: [], platforms: [] };
  const terrain = createTerrain(terrainDef);
  const duration = DURATIONS[settings.duration] ?? 120;
  const f = createFlight(ac, { x: 0, y: terrain.floorAt(0) + 260, speed: ac.cruise, throttle: 0.7, gearDown: false });
  return {
    aircraft: ac.id, scene: Object.hasOwn(SCENES, settings.scene) ? settings.scene : "sea", rollCd: 0,
    f, terrainDef, seed, time: 0, timeLeft: duration, duration, points: 0, combo: 0, comboT: 0, bestCombo: 0, nextIdx: 0, rings: 0, bridges: 0, loops: 0, rolls: 0,
    loopAcc: 0, prevPitch: f.pitch, prevX: f.x, under: null, trail: [], trailT: 0, popups: [], endT: null, outcome: null,
  };
}

// Award points for a trick through the combo system; returns the awarded amount.
export function award(s, base, label) {
  s.combo++;
  s.comboT = COMBO_WINDOW;
  s.bestCombo = Math.max(s.bestCombo, s.combo);
  const pts = base * comboMultiplier(s.combo);
  s.points += pts;
  s.popups.push({ text: `${label} +${pts}`, t: 2 });
  if (s.popups.length > 3) s.popups.shift();
  return pts;
}

// Track continuous nose rotation; a full revolution is a loop. Returns true when a loop completes.
export function trackLoop(s, dt) {
  const dp = wrapAngle(s.f.pitch - s.prevPitch);
  s.prevPitch = s.f.pitch;
  if (Math.abs(dp) / dt < 0.3) s.loopAcc *= 1 - 0.8 * dt;
  else if (s.loopAcc * dp < 0) s.loopAcc = dp;
  else s.loopAcc += dp;
  if (Math.abs(s.loopAcc) >= Math.PI * 2 * 0.97) { s.loopAcc = 0; return true; }
  return false;
}

export const inBridgeDeck = (b, f) => Math.abs(f.x - b.x) <= BRIDGE_HALF + 6 && f.y > b.deckY - 14 && f.y < b.deckY + 8;

// Validate a saved state (untrusted JSON); anything malformed falls back to a fresh run. Saved aircraft/scene win over live settings.
export function restoreState(saved, settings, random) {
  if (!isObj(saved)) return initState(settings, random);
  const ac = getAircraft(aircraftId(saved.aircraft, settings.aircraft ?? "fighter"));
  const f = sanitizeFlight(saved.f, ac);
  const terrainDef = sanitizeTerrainDef(saved.terrainDef, ["sea", "hills", "mountains"]);
  if (!f || !terrainDef || !Number.isFinite(saved.seed)) return initState(settings, random);
  const int = (v, def, hi) => Math.round(finite(v, def, 0, hi));
  const U = isObj(saved.under) ? saved.under : null;
  const duration = oneOf(saved.duration, [90, 120, 180], 120);
  return {
    aircraft: ac.id, scene: Object.hasOwn(SCENES, saved.scene) ? saved.scene : Object.hasOwn(SCENES, settings.scene) ? settings.scene : "sea", rollCd: finite(saved.rollCd, 0, 0, ROLL_COOLDOWN),
    f, terrainDef, seed: clamp(saved.seed, -1e9, 1e9), time: finite(saved.time, 0, 0, 1e7), timeLeft: finite(saved.timeLeft, duration, -10, 180), duration,
    points: finite(saved.points, 0, 0, 150000), combo: int(saved.combo, 0, 1e5), comboT: finite(saved.comboT, 0, 0, COMBO_WINDOW), bestCombo: int(saved.bestCombo, 0, 1e5), nextIdx: int(saved.nextIdx, 0, 1e5),
    rings: int(saved.rings, 0, 1e5), bridges: int(saved.bridges, 0, 1e5), loops: int(saved.loops, 0, 1e5), rolls: int(saved.rolls, 0, 1e5),
    loopAcc: finite(saved.loopAcc, 0, -20, 20), prevPitch: finite(saved.prevPitch, f.pitch, -10, 10), prevX: finite(saved.prevX, f.x, -1e7, 1e7),
    under: U && Number.isFinite(U.i) ? { i: Math.round(clamp(U.i, 0, 1e5)), below: U.below === true, hit: U.hit === true } : null,
    trail: list(saved.trail, 140, (p) => (isObj(p) && Number.isFinite(p.x) && Number.isFinite(p.y) ? { x: clamp(p.x, -1e7, 1e7), y: clamp(p.y, -1e4, 1e5) } : null)),
    trailT: finite(saved.trailT, 0, -10, 10), popups: list(saved.popups, 3, (p) => (isObj(p) ? { text: str(p.text, "", 40), t: finite(p.t, 0, 0, 10) } : null)),
    endT: saved.endT === null ? null : finite(saved.endT, null, 0, 60), outcome: oneOf(saved.outcome, ["crash", "time"], null),
  };
}

export function create({ settings = {}, saved, random = Math.random } = {}) {
  const s = saved ? restoreState(saved, settings, random) : initState(settings, random);
  const ac = getAircraft(s.aircraft);
  const scene = SCENES[s.scene] ?? SCENES.sea;
  const terrain = createTerrain(s.terrainDef);
  const fx = createFx();
  const env = { terrain, wind: 0, turbulence: 0.1, seed: s.seed };
  const smoke = settings.smoke !== false;
  const game = {
    over: null,
    state: s,
    get level() { return 1 + Math.floor(s.points / 2000); },
    get score() { return Math.round(s.points); },
    hud: () => [
      { label: "Time", value: `${Math.max(0, Math.ceil(s.timeLeft))}s` },
      { label: "Combo", value: `x${comboMultiplier(s.combo)} (${s.combo})` },
      { label: "Rings", value: s.rings },
      { label: "Loops / rolls", value: `${s.loops} / ${s.rolls}` },
      ...flightHud(s.f, ac).slice(2, 4),
    ],
    snapshot: () => JSON.parse(JSON.stringify(s)),
    update(dt, input) {
      step(s, dt, readControls(input), ac, env, random, fx, game, smoke);
      fx.update(dt);
    },
    render(ctx) { drawFrame(ctx, s, ac, terrain, fx, scene); },
  };
  return game;
}

// One simulation step (exported for tests).
export function step(s, dt, ctl, ac, env, random, fx, game, smoke = true) {
  if (game.over) return;
  const f = s.f;
  if (s.endT !== null) { s.endT -= dt; if (s.endT <= 0) finish(s, game); return; }
  s.time += dt;
  s.timeLeft -= dt;
  s.comboT = Math.max(0, s.comboT - dt);
  if (s.comboT === 0) s.combo = 0;
  for (const p of s.popups) p.t -= dt;
  s.popups = s.popups.filter((p) => p.t > 0);

  s.rollCd = Math.max(0, (s.rollCd ?? 0) - dt);
  if (ctl.actionPressed) startRoll(f, 1, false);
  if (s.rollCd <= 0 && (ctl.extraPressed || ctl.extra2Pressed) && startRoll(f, ctl.extraPressed ? 1 : -1, true)) s.rollCd = ROLL_COOLDOWN;
  s.prevX = f.x;
  const events = stepFlight(f, ac, dt, ctl, env);
  for (const e of events) {
    if (e.type === "roll") { s.rolls++; award(s, POINTS.roll, "Barrel roll"); beep(700, 0.08); }
    else if (e.type === "crash") { explode(fx, f.x, f.y, random, 1.3); s.outcome = "crash"; s.endT = END_DELAY; beep(70, 0.5, { type: "sawtooth", volume: 0.08 }); }
    else if (e.type === "touchdown" && e.damage > 0) { s.combo = 0; s.comboT = 0; }
  }
  if (f.crashed) return;
  if (trackLoop(s, dt) && f.y - env.terrain.floorAt(f.x) > 30) { s.loops++; award(s, POINTS.loop, "Loop"); beep(880, 0.1); }

  // Continuous bonuses: inverted flight and low flying.
  const height = f.y - env.terrain.floorAt(f.x);
  if (!f.onGround && height > 12) {
    if (Math.cos(f.roll) < -0.7) s.points += POINTS.invertedPerSec * comboMultiplier(s.combo) * dt;
    if (height < 45 && Math.hypot(f.vx, f.vy) > ac.stall) s.points += POINTS.lowPerSec * comboMultiplier(s.combo) * dt;
  }
  handleCourse(s, f, ac, env, fx, random);

  s.trailT -= dt;
  if (smoke && s.trailT <= 0 && !f.onGround) { s.trailT = 0.05; s.trail.push({ x: Math.round(f.x - ac.size * 0.7), y: Math.round(f.y) }); if (s.trail.length > 140) s.trail.shift(); }
  if (f.hp < ac.hp * 0.5) smokePuff(fx, f.x, f.y, random, "#1f2937");
  if (s.timeLeft <= 0 && s.endT === null) { s.outcome = "time"; s.endT = 1; }
}

// Rings and bridges ahead of the aircraft.
export function handleCourse(s, f, ac, env, fx, random) {
  const obj = courseObject(s.seed, s.nextIdx, env.terrain, ac);
  if (obj.type === "ring") {
    if (s.prevX < obj.x && f.x >= obj.x) {
      if (Math.abs(f.y - obj.y) <= obj.r) { s.rings++; award(s, POINTS.ring, "Ring"); beep(900, 0.08); }
      else { s.combo = 0; s.comboT = 0; }
      s.nextIdx++;
    }
    return;
  }
  const x0 = obj.x - BRIDGE_HALF, x1 = obj.x + BRIDGE_HALF;
  if (!s.under && s.prevX < x0 && f.x >= x0) s.under = { i: obj.i, below: f.y < obj.deckY - 10, hit: false };
  if (s.under && s.under.i === obj.i) {
    if (!s.under.hit && inBridgeDeck(obj, f)) {
      s.under.hit = true; s.combo = 0; s.comboT = 0;
      f.hp -= ac.hp * 0.55;
      explode(fx, f.x, f.y, random, 0.7);
      beep(100, 0.25, { type: "sawtooth" });
    }
    if (s.prevX < x1 && f.x >= x1) {
      if (s.under.below && !s.under.hit && f.y < obj.deckY) { s.bridges++; award(s, POINTS.bridge, "Under the bridge"); }
      s.under = null;
      s.nextIdx++;
    }
  } else if (f.x > x1 + 5) { s.nextIdx++; s.under = null; }
}

function finish(s, game) {
  if (s.outcome === "crash") game.over = { completed: false, summary: `Crashed with ${Math.round(s.points)} points: ${s.rings} rings, ${s.loops} loops, ${s.rolls} rolls.` };
  else game.over = { completed: true, summary: `Time! ${Math.round(s.points)} points - ${s.rings} rings, ${s.bridges} bridges, ${s.loops} loops, ${s.rolls} rolls, best combo ${s.bestCombo}.` };
}

function drawCourse(ctx, s, ac, terrain, cam) {
  for (let k = 0; k < 4; k++) {
    const idx = s.nextIdx + k - 1;
    if (idx < 0) continue;
    const o = courseObject(s.seed, idx, terrain, ac);
    const p = toScreen(cam, o.x, o.type === "ring" ? o.y : o.deckY);
    if (p.x < -200 || p.x > W + 200) continue;
    if (o.type === "ring") {
      const top = toScreen(cam, o.x, o.y + o.r), bot = toScreen(cam, o.x, o.y - o.r);
      ctx.strokeStyle = idx === s.nextIdx ? "#fde047" : idx < s.nextIdx ? "rgba(148,163,184,0.5)" : "#e2e8f0";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(top.x, (top.y + bot.y) / 2, 10, (bot.y - top.y) / 2, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 1;
    } else {
      const a = toScreen(cam, o.x - BRIDGE_HALF, o.deckY), b = toScreen(cam, o.x + BRIDGE_HALF, o.deckY), g = toScreen(cam, o.x, o.floor);
      ctx.fillStyle = "#b45309";
      ctx.fillRect(a.x, a.y - 5, b.x - a.x, 12 * cam.s + 2);
      ctx.fillStyle = "rgba(120,53,15,0.55)"; // piers sit behind the flight path
      ctx.fillRect(a.x + 6, a.y, 8, Math.max(2, g.y - a.y));
      ctx.fillRect(b.x - 14, a.y, 8, Math.max(2, g.y - a.y));
      ctx.strokeStyle = "#fbbf24";
      ctx.beginPath();
      ctx.moveTo(a.x, a.y - 5); ctx.quadraticCurveTo((a.x + b.x) / 2, a.y - 60 * cam.s, b.x, a.y - 5);
      ctx.stroke();
    }
  }
}

function drawFrame(ctx, s, ac, terrain, fx, scene) {
  const f = s.f;
  const cam = cameraFor(f, terrain, zoomFor(agl(f, terrain), 0.5, 0.9));
  drawWorld(ctx, cam, terrain, { theme: scene.theme, t: s.time });
  drawCourse(ctx, s, ac, terrain, cam);
  if (s.trail.length > 1) {
    ctx.strokeStyle = ac.accent;
    ctx.lineWidth = 3;
    for (let i = 1; i < s.trail.length; i++) {
      const a = toScreen(cam, s.trail[i - 1].x, s.trail[i - 1].y), b = toScreen(cam, s.trail[i].x, s.trail[i].y);
      ctx.globalAlpha = i / s.trail.length * 0.8;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;
  }
  fx.draw(ctx, cam);
  if (!f.crashed) drawAircraft(ctx, f, ac, cam);
  drawInstruments(ctx, f, ac, { agl: agl(f, terrain) });
  text(ctx, `${Math.max(0, Math.ceil(s.timeLeft))}s`, W / 2, 28, { size: 22, align: "center", color: s.timeLeft < 15 ? "#f87171" : "#f8fafc" });
  if (s.combo > 0) {
    text(ctx, `COMBO x${comboMultiplier(s.combo)}`, W / 2, 50, { size: 15, align: "center", color: "#fde047" });
    ctx.fillStyle = "rgba(250,204,21,0.8)";
    ctx.fillRect(W / 2 - 50, 56, (100 * s.comboT) / COMBO_WINDOW, 4);
  }
  s.popups.forEach((p, i) => text(ctx, p.text, W - 14, 30 + i * 18, { size: 14, align: "right", color: "#bbf7d0" }));
  if (s.endT !== null && s.outcome === "crash") bannerText(ctx, "CRASH", { y: H / 2, color: "#f87171", size: 34 });
}

export default { width: W, height: H, create };
