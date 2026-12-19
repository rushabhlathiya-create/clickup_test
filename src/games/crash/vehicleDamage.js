import { clamp, createParticles, text } from "../../platform/draw.js";
import { beep } from "../../platform/sound.js";
import {
  applyDamage, boundsRect, collideBodies, crashFx, createCar, damageEffects, damageFx, drawBar, drawBox, drawCar, driveCar,
  driveInput, health, isNum, isObj, makeBox, overlay, packBody, pickKey, r2, restoreResult, toKmh, unpackBody, VEHICLES, vehicleFor, ZONES,
} from "./crashKit.js";

// Realistic Vehicle Damage Simulator: drive a hazard course while zone damage degrades your car
// (engine = power loss and fire, wheels = grip and steering, sides = pull). Repair kits fix zones.
export const W = 800;
export const H = 480;
export const COURSE_LENGTH = 6000;
export const ROAD = { y: 90, h: 300 };
export const HAZARD_POINTS = 50;
export const FINISH_BONUS = 200;
const START_X = 80;
const DIFFICULTY = { easy: { spacing: 340, scale: 0.7 }, normal: { spacing: 280, scale: 1 }, hard: { spacing: 230, scale: 1.3 } };
const REPAIR_AMOUNT = 40;
const MAX_KITS = 3;
const BURN_RATE = 3; // engine damage per second while on fire

const HAZARD_TYPES = [
  { type: "barrier", weight: 3, solid: true }, { type: "rock", weight: 2, solid: true }, { type: "swinger", weight: 1.5, solid: true },
  { type: "oil", weight: 2 }, { type: "pothole", weight: 2 }, { type: "spikes", weight: 1.5 }, { type: "flames", weight: 1 },
];

function pickType(random) {
  const total = HAZARD_TYPES.reduce((s, t) => s + t.weight, 0);
  let r = random() * total;
  for (const t of HAZARD_TYPES) { r -= t.weight; if (r <= 0) return t; }
  return HAZARD_TYPES[0];
}

export function makeHazard(type, x, random) {
  const lo = ROAD.y + 40, hi = ROAD.y + ROAD.h - 40;
  const y = lo + random() * (hi - lo);
  const h = { type, solid: false, hit: false, cleared: false, baseY: y, x, y, len: 30, wid: 30, amp: 0, freq: 0 };
  if (type === "barrier") { Object.assign(h, { solid: true, len: 26, wid: 150, baseY: y < 240 ? ROAD.y + 75 : ROAD.y + ROAD.h - 75 }); h.y = h.baseY; }
  else if (type === "rock") Object.assign(h, { solid: true, len: 32, wid: 32 });
  else if (type === "swinger") Object.assign(h, { solid: true, len: 22, wid: 90, amp: 85, freq: 1.4, baseY: 240 });
  else if (type === "oil") Object.assign(h, { len: 130, wid: 130 });
  else if (type === "pothole") Object.assign(h, { len: 44, wid: 70 });
  else if (type === "spikes") Object.assign(h, { len: 20, wid: 150 });
  else if (type === "flames") Object.assign(h, { len: 70, wid: 70 });
  return h;
}

export function buildCourse(difficulty, random) {
  const spacing = (DIFFICULTY[difficulty] ?? DIFFICULTY.normal).spacing;
  const hazards = [], pickups = [];
  let x = 520, n = 0;
  while (x < COURSE_LENGTH - 300) {
    hazards.push(makeHazard(pickType(random).type, x, random));
    x += spacing * (0.85 + random() * 0.3);
    if (++n % 3 === 0) pickups.push({ x: x - spacing * 0.5, y: ROAD.y + 30 + random() * (ROAD.h - 60), taken: false });
  }
  return { hazards, pickups };
}

export const hazardY = (h, time) => (h.amp ? h.baseY + Math.sin(time * h.freq) * h.amp : h.y);

export function newState(settings, random = Math.random) {
  const d = DIFFICULTY[settings.difficulty] ?? DIFFICULTY.normal;
  const v = vehicleFor(settings.vehicle);
  const player = createCar(settings.vehicle, START_X, ROAD.y + ROAD.h / 2, 0, { color: v.color });
  player.wheelBias = random() < 0.5 ? -1 : 1;
  return { vehicle: pickKey(VEHICLES, settings.vehicle, "sedan"), difficulty: pickKey(DIFFICULTY, settings.difficulty, "normal"), player, ...buildCourse(settings.difficulty, random), scale: d.scale, time: 0, bestX: START_X, cleared: 0, kits: 1, repairs: 0, bonus: 0, result: null };
}

export const progress = (s) => clamp((s.bestX - START_X) / (COURSE_LENGTH - START_X), 0, 1);
export const computeScore = (s) => Math.floor((s.bestX - START_X) / 10) + s.cleared * HAZARD_POINTS + s.bonus;

// Uses one repair kit: reduces every zone's damage (which also puts out an engine fire below 85).
export function useRepairKit(s) {
  if (s.kits <= 0 || ZONES.every((z) => s.player.zones[z] === 0)) return false;
  s.kits--; s.repairs++;
  for (const z of ZONES) s.player.zones[z] = Math.max(0, s.player.zones[z] - REPAIR_AMOUNT);
  return true;
}

const overlapsArea = (p, h, y) => Math.abs(p.x - h.x) < h.len / 2 + 8 && Math.abs(p.y - y) < h.wid / 2 + 8;

// One simulation step; returns impacts for effects.
export function step(s, dt, ctrl, repair = false) {
  if (s.result) return [];
  s.time += dt;
  const p = s.player;
  if (repair) useRepairKit(s);
  let surface = 1;
  const events = [];
  for (const h of s.hazards) {
    if (Math.abs(h.x - p.x) > 200) continue;
    const y = hazardY(h, s.time);
    if (h.solid) {
      const box = makeBox(h.x, y, h.len, h.wid, { kind: "hazard" });
      const hit = collideBodies(p, box, 0.3);
      if (hit && hit.speed > 20) {
        h.hit = true;
        events.push({ point: hit.point, speed: hit.speed });
        applyDamage(p, hit.point, hit.speed, Infinity, { scale: s.scale * (h.type === "rock" ? 0.8 : 1) });
      }
    } else if (overlapsArea(p, h, y)) {
      if (h.type === "oil") surface = 0.2;
      if (!h.hit) {
        h.hit = true;
        const zones = p.zones;
        if (h.type === "pothole") zones.wheels = Math.min(100, zones.wheels + 14 * s.scale);
        if (h.type === "spikes") zones.wheels = Math.min(100, zones.wheels + 35 * s.scale);
        if (h.type === "flames") zones.engine = Math.min(100, zones.engine + 40 * s.scale);
        if (h.type !== "oil") events.push({ point: { x: p.x, y: p.y }, speed: 60 });
      }
    }
    if (!h.cleared && p.x > h.x + h.len / 2 + 25) { h.cleared = true; if (!h.hit) s.cleared++; }
  }
  for (const k of s.pickups) {
    if (!k.taken && Math.hypot(k.x - p.x, k.y - p.y) < 26 && s.kits < MAX_KITS) { k.taken = true; s.kits++; }
  }
  driveCar(p, dt, { ...ctrl, surface });
  const wall = boundsRect(p, { x: 0, y: ROAD.y, w: COURSE_LENGTH + 400, h: ROAD.h }, 0.3);
  if (wall && wall.speed > 30) {
    events.push({ point: wall.point, speed: wall.speed });
    applyDamage(p, wall.point, wall.speed, Infinity, { scale: s.scale * 0.5 });
  }
  if (damageEffects(p).burning) p.zones.engine = Math.min(100, p.zones.engine + BURN_RATE * dt);
  s.bestX = Math.max(s.bestX, p.x);

  if (p.zones.engine >= 100) s.result = { completed: false, summary: `Engine destroyed after ${Math.round(s.bestX - START_X)} m.` };
  else if (health(p) <= 0) s.result = { completed: false, summary: `Vehicle wrecked after ${Math.round(s.bestX - START_X)} m, ${s.cleared} hazards cleared.` };
  else if (p.x >= COURSE_LENGTH) {
    s.bonus += FINISH_BONUS + Math.round(health(p) * 5);
    s.result = { completed: true, summary: `Course finished with ${Math.round(health(p))}% condition and ${s.cleared} hazards cleared.` };
  }
  return events;
}

// Compact save: hazards and pickups as short tuples, rounded floats, no dents beyond a few.
export function packState(s) {
  return {
    vehicle: s.vehicle, difficulty: s.difficulty, time: r2(s.time), bestX: Math.floor(s.bestX * 100) / 100, cleared: s.cleared, kits: s.kits, repairs: s.repairs, bonus: Math.round(s.bonus), result: s.result,
    wheelBias: s.player.wheelBias, player: packBody(s.player),
    hazards: s.hazards.map((h) => [h.type, r2(h.x), r2(h.baseY), h.hit ? 1 : 0, h.cleared ? 1 : 0]),
    pickups: s.pickups.map((k) => [r2(k.x), r2(k.y), k.taken ? 1 : 0]),
  };
}

const HAZARD_NAMES = HAZARD_TYPES.map((t) => t.type);
const COURSE_BOX = { x: [0, COURSE_LENGTH + 400], y: [ROAD.y, ROAD.y + ROAD.h] };

export function restoreState(saved, settings, random) {
  const s = newState(isObj(saved) ? { ...settings, vehicle: pickKey(VEHICLES, saved.vehicle, "sedan"), difficulty: pickKey(DIFFICULTY, saved.difficulty, "normal") } : settings, random);
  if (!isObj(saved)) return s;
  unpackBody(s.player, saved.player, COURSE_BOX);
  if (saved.wheelBias === 1 || saved.wheelBias === -1) s.player.wheelBias = saved.wheelBias;
  const hazards = Array.isArray(saved.hazards) ? saved.hazards.slice(0, 80).filter((h) => Array.isArray(h) && HAZARD_NAMES.includes(h[0]) && isNum(h[1]) && isNum(h[2])) : [];
  if (hazards.length) {
    s.hazards = hazards.map(([type, x, y, hit, cleared]) => {
      const h = makeHazard(type, Math.max(0, Math.min(COURSE_LENGTH + 400, x)), () => 0.5);
      h.baseY = h.y = Math.max(ROAD.y, Math.min(ROAD.y + ROAD.h, y));
      h.hit = hit === 1; h.cleared = cleared === 1;
      return h;
    });
    s.pickups = (Array.isArray(saved.pickups) ? saved.pickups.slice(0, 40) : []).filter((k) => Array.isArray(k) && isNum(k[0]) && isNum(k[1]))
      .map((k) => ({ x: Math.max(0, Math.min(COURSE_LENGTH + 400, k[0])), y: Math.max(ROAD.y, Math.min(ROAD.y + ROAD.h, k[1])), taken: k[2] === 1 }));
  }
  overlay(s, saved, { time: [0, 1e5], bestX: [START_X, COURSE_LENGTH + 400], cleared: [0, 1000, true], kits: [0, MAX_KITS, true], repairs: [0, 1000, true], bonus: [0, 1e5, true] });
  s.result = restoreResult(saved.result);
  return s;
}

export function create({ settings = {}, saved, random = Math.random } = {}) {
  const particles = createParticles(240);
  const s = restoreState(saved, settings, random);
  const game = {
    level: 1,
    over: s.result ?? null,
    get score() { return computeScore(s); },
    state: s,
    hud: () => [
      { label: "Speed", value: `${Math.round(toKmh(Math.hypot(s.player.vx, s.player.vy)))} km/h` },
      { label: "Condition", value: `${Math.round(health(s.player))}%` },
      { label: "Repair kits", value: s.kits },
      { label: "Course", value: `${Math.round(progress(s) * 100)}%` },
    ],
    snapshot: () => packState(s),
    update(dt, input) {
      if (game.over) return;
      const events = step(s, dt, { ...driveInput(input.down), boost: false }, input.pressed?.extra);
      for (const e of events) {
        crashFx(particles, e.point, e.speed, random);
        if (e.speed > 50) beep(80, 0.1, { type: "sawtooth" });
      }
      damageFx(particles, s.player, dt, random);
      particles.update(dt);
      game.over = s.result;
    },
    render(ctx) { drawFrame(ctx, s, particles); },
  };
  return game;
}

const HAZARD_COLORS = { barrier: "#f59e0b", rock: "#78716c", swinger: "#ef4444", oil: "rgba(15,23,42,0.85)", pothole: "#1c1917", spikes: "#cbd5e1", flames: "rgba(249,115,22,0.8)" };

function drawFrame(ctx, s, particles) {
  const camX = clamp(s.player.x - 240, 0, COURSE_LENGTH + 400 - W);
  ctx.fillStyle = "#14532d"; ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(-camX, 0);
  ctx.fillStyle = "#374151"; ctx.fillRect(camX, ROAD.y, W, ROAD.h);
  ctx.fillStyle = "#e5e7eb";
  for (let x = Math.floor(camX / 80) * 80; x < camX + W; x += 80) ctx.fillRect(x, ROAD.y + ROAD.h / 2 - 2, 40, 4);
  ctx.fillStyle = "#facc15"; ctx.fillRect(camX, ROAD.y - 6, W, 6); ctx.fillRect(camX, ROAD.y + ROAD.h, W, 6);
  ctx.fillStyle = "#f8fafc";
  for (let y = ROAD.y; y < ROAD.y + ROAD.h; y += 20) ctx.fillRect(COURSE_LENGTH, y, 14, 10);
  for (const h of s.hazards) {
    if (h.x < camX - 150 || h.x > camX + W + 150) continue;
    const y = hazardY(h, s.time);
    ctx.fillStyle = HAZARD_COLORS[h.type];
    if (h.type === "oil" || h.type === "flames") { ctx.beginPath(); ctx.ellipse(h.x, y, h.len / 2, h.wid / 2, 0, 0, Math.PI * 2); ctx.fill(); }
    else if (h.solid) drawBox(ctx, { x: h.x, y, h: 0, len: h.len, wid: h.wid }, HAZARD_COLORS[h.type], "#0f172a");
    else ctx.fillRect(h.x - h.len / 2, y - h.wid / 2, h.len, h.wid);
  }
  for (const k of s.pickups) if (!k.taken) { ctx.fillStyle = "#22c55e"; ctx.fillRect(k.x - 10, k.y - 10, 20, 20); text(ctx, "+", k.x, k.y + 7, { size: 20, color: "#fff", align: "center", weight: "800" }); }
  drawCar(ctx, s.player);
  particles.draw(ctx);
  ctx.restore();
  drawZonePanel(ctx, s);
}

function drawZonePanel(ctx, s) {
  ctx.fillStyle = "rgba(2,6,23,0.72)"; ctx.fillRect(8, 8, 190, 124);
  ZONES.forEach((z, i) => {
    const d = s.player.zones[z];
    drawBar(ctx, 76, 18 + i * 19, 112, 9, d / 100, d > 70 ? "#ef4444" : d > 35 ? "#f59e0b" : "#22c55e");
    text(ctx, z, 16, 27 + i * 19, { size: 12, color: "#cbd5e1" });
  });
  const fe = damageEffects(s.player);
  if (fe.burning) text(ctx, "ENGINE ON FIRE - use a repair kit (E)", W / 2, 30, { size: 18, color: "#fb923c", align: "center", weight: "800" });
  else if (Math.abs(fe.pull) > 0.15) text(ctx, "Car pulls to one side", W / 2, 30, { size: 14, color: "#fde047", align: "center" });
  drawBar(ctx, W - 208, 24, 190, 8, progress(s), "#38bdf8", "Course progress");
}

export default { width: W, height: H, create };
