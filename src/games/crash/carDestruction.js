import { clamp, createParticles, text } from "../../platform/draw.js";
import { beep } from "../../platform/sound.js";
import {
  applyDamage, boundsRect, collideBodies, crashFx, createCar, damageFx, drawBar, drawBox, drawCar, driveCar, driveInput,
  health, isObj, makeBody, numSetting, overlay, packBody, pickKey, r2, restoreResult, stepFree, unpackBody, VEHICLES, vehicleFor,
} from "./crashKit.js";

// Car Destruction Simulator: wreck every car and crate in the arena before time runs out.
// Score = damage dealt x combo multiplier (chain hits within 2 s), plus a bonus per wreck.
export const W = 800;
export const H = 480;
export const POINTS_PER_DAMAGE = 4;
export const WRECK_BONUS = 50;
export const COMBO_WINDOW = 2;
export const MAX_COMBO = 5;
export const BUCKET_CAPACITY = 600;
export const BUCKET_REFILL = 1000; // points per second a player can possibly earn
const HIT_COOLDOWN = 0.2;
const ARENA = { x: 14, y: 14, w: W - 28, h: H - 28 };
const DENSITY = { few: { cars: 5, props: 4 }, normal: { cars: 7, props: 6 }, many: { cars: 10, props: 9 } };
const TARGET_COLORS = ["#e2e8f0", "#fde047", "#f472b6", "#2dd4bf", "#fb923c", "#a3e635", "#94a3b8", "#c084fc", "#38bdf8", "#f87171"];

// Detachable body parts: a part flies off once its zone's damage passes the threshold.
export const PART_DEFS = [
  { name: "front bumper", zone: "front", thr: 30, lx: 21, ly: 0, w: 5, h: 18 },
  { name: "hood", zone: "front", thr: 65, lx: 12, ly: 0, w: 12, h: 16 },
  { name: "rear bumper", zone: "rear", thr: 30, lx: -21, ly: 0, w: 5, h: 18 },
  { name: "trunk", zone: "rear", thr: 65, lx: -13, ly: 0, w: 11, h: 16 },
  { name: "left door", zone: "left", thr: 40, lx: -2, ly: -10, w: 14, h: 4 },
  { name: "right door", zone: "right", thr: 40, lx: -2, ly: 10, w: 14, h: 4 },
];

export function makeTarget(kind, x, y, heading, color) {
  const t = kind === "car"
    ? createCar("sedan", x, y, heading, { color, mass: 12 })
    : makeBody({ x, y, heading, len: kind === "crate" ? 26 : 16, wid: kind === "crate" ? 26 : 16, mass: kind === "crate" ? 6 : 5, tough: kind === "crate" ? 0.5 : 0.7, color, kind });
  t.parts = kind === "car" ? PART_DEFS.map((p) => ({ ...p, gone: false })) : [];
  t.hitCd = 0;
  t.wrecked = false;
  return t;
}

// Scatters targets with a minimum spacing, away from the player's spawn.
export function placeTargets(count, random, avoid = [{ x: 120, y: 240 }]) {
  const spots = [];
  let guard = 0;
  while (spots.length < count && guard++ < 600) {
    const p = { x: 150 + random() * 600, y: 50 + random() * 380 };
    const minGap = guard > 300 ? 38 : 70;
    if ([...spots, ...avoid].every((q) => Math.hypot(q.x - p.x, q.y - p.y) > minGap)) spots.push(p);
  }
  return spots;
}

export function newState(settings, random = Math.random) {
  const v = vehicleFor(settings.vehicle);
  const d = DENSITY[settings.density] ?? DENSITY.normal;
  const spots = placeTargets(d.cars + d.props, random);
  const targets = spots.map((p, i) => i < d.cars
    ? makeTarget("car", p.x, p.y, random() * Math.PI * 2, TARGET_COLORS[i % TARGET_COLORS.length])
    : makeTarget(i % 3 === 0 ? "barrel" : "crate", p.x, p.y, random() * Math.PI * 2, i % 3 === 0 ? "#f97316" : "#a16207"));
  const player = createCar(settings.vehicle, 80, 240, 0, { color: v.color });
  return {
    vehicle: VEHICLES[settings.vehicle] ? settings.vehicle : "sedan", player, targets, debris: [], time: 0, limit: numSetting(settings.timeLimit, 90, 30, 300),
    immortal: settings.immortal === true || settings.immortal === "true",
    damageDealt: 0, points: 0, bonus: 0, chain: 0, comboTimer: 0, bucket: BUCKET_CAPACITY, wrecks: 0, result: null,
  };
}

export const comboMultiplier = (chain) => clamp(1 + Math.floor(chain / 3), 1, MAX_COMBO);
export const totalTargets = (s) => s.targets.length;

const KINDS = ["car", "barrel", "crate"];
const MAX_TARGETS = 30;
const ARENA_BOX = { x: [0, W], y: [0, H] };

// Compact save: rounded motion + damage only. Debris, dents beyond a few and all static data are rebuilt on restore.
export function packState(s) {
  return {
    vehicle: s.vehicle, time: r2(s.time), limit: s.limit, immortal: s.immortal, damageDealt: r2(s.damageDealt), points: Math.round(s.points), bonus: Math.round(s.bonus),
    chain: s.chain, comboTimer: r2(s.comboTimer), bucket: r2(s.bucket), wrecks: s.wrecks, result: s.result,
    player: packBody(s.player),
    targets: s.targets.map((t) => ({ ...packBody(t), k: t.kind, wr: t.wrecked ? 1 : 0, g: t.parts.map((p) => (p.gone ? 1 : 0)).join("") })),
  };
}

// Rebuilds a state from a (possibly hostile) save; anything malformed falls back to fresh defaults.
export function restoreState(saved, settings, random) {
  const s = newState(settings, random);
  if (!isObj(saved)) return s;
  const vehicle = pickKey(VEHICLES, saved.vehicle, s.vehicle);
  s.vehicle = vehicle;
  s.player = unpackBody(createCar(vehicle, 80, 240, 0, { color: vehicleFor(vehicle).color }), saved.player, ARENA_BOX);
  if (Array.isArray(saved.targets) && saved.targets.length > 0 && saved.targets.length <= MAX_TARGETS && saved.targets.every(isObj)) {
    s.targets = saved.targets.map((p, i) => {
      const kind = KINDS.includes(p.k) ? p.k : "crate";
      const color = kind === "car" ? TARGET_COLORS[i % TARGET_COLORS.length] : kind === "barrel" ? "#f97316" : "#a16207";
      const t = unpackBody(makeTarget(kind, 400, 240, 0, color), p, ARENA_BOX);
      t.wrecked = p.wr === 1;
      if (typeof p.g === "string") t.parts.forEach((part, k) => { part.gone = p.g[k] === "1"; });
      return t;
    });
  }
  overlay(s, saved, { time: [0, 1e4], limit: [30, 300], damageDealt: [0, 1e6], points: [0, 1e6, true], bonus: [0, 1e6, true], chain: [0, 1e4, true], comboTimer: [0, COMBO_WINDOW], bucket: [0, BUCKET_CAPACITY] });
  if (typeof saved.immortal === "boolean") s.immortal = saved.immortal;
  s.wrecks = s.targets.filter((t) => t.wrecked).length;
  s.result = restoreResult(saved.result);
  return s;
}

export function create({ settings = {}, saved, random = Math.random } = {}) {
  const particles = createParticles(300);
  const s = restoreState(saved, settings, random);
  const game = {
    level: 1,
    over: s.result ?? null,
    get score() { return Math.round(s.points + s.bonus); },
    state: s,
    hud: () => [
      { label: "Time", value: `${Math.max(0, Math.ceil(s.limit - s.time))}s` },
      { label: "Combo", value: `x${comboMultiplier(s.chain)}` },
      { label: "Wrecked", value: `${s.wrecks}/${s.targets.length}` },
      { label: "Car", value: `${Math.round(health(s.player))}%` },
    ],
    snapshot: () => packState(s),
    update(dt, input) {
      if (game.over) return;
      const events = step(s, dt, { ...driveInput(input.down), boost: false }, random);
      for (const e of events) {
        crashFx(particles, e.point, e.speed, random);
        if (e.speed > 70) beep(60 + Math.min(e.speed, 300) * 0.25, 0.1, { type: "sawtooth" });
      }
      for (const t of s.targets) damageFx(particles, t, dt, random);
      damageFx(particles, s.player, dt, random);
      particles.update(dt);
      game.over = s.result;
    },
    render(ctx) { drawFrame(ctx, s, particles); },
  };
  return game;
}

// Awards points for damage, limited by a token bucket so the score rate stays bounded.
function grant(s, points) {
  const given = Math.min(points, s.bucket);
  s.bucket -= given;
  s.points += given;
}

function detachParts(s, t, point, random) {
  const c = Math.cos(t.h), sn = Math.sin(t.h);
  for (const p of t.parts) {
    if (p.gone || t.zones[p.zone] < p.thr) continue;
    p.gone = true;
    const wx = t.x + p.lx * c - p.ly * sn, wy = t.y + p.lx * sn + p.ly * c;
    const away = Math.atan2(wy - point.y, wx - point.x) + (random() - 0.5) * 0.8;
    const sp = 120 + random() * 120;
    s.debris.push({ x: wx, y: wy, h: t.h, vx: t.vx + Math.cos(away) * sp, vy: t.vy + Math.sin(away) * sp, w: (random() - 0.5) * 14, len: p.w, wid: p.h, color: t.color, invMass: 1, life: 5 });
    if (s.debris.length > 40) s.debris.shift();
  }
}

// One simulation step; returns impacts for effects.
export function step(s, dt, ctrl, random = Math.random) {
  if (s.result) return [];
  s.time += dt;
  s.bucket = Math.min(BUCKET_CAPACITY, s.bucket + BUCKET_REFILL * dt);
  s.comboTimer = Math.max(0, s.comboTimer - dt);
  if (s.comboTimer === 0) s.chain = 0;
  driveCar(s.player, dt, ctrl);
  for (const t of s.targets) { stepFree(t, dt, 1.6, 3); t.hitCd = Math.max(0, t.hitCd - dt); }
  for (const d of s.debris) { stepFree(d, dt, 1.8, 1.5); d.life -= dt; }
  s.debris = s.debris.filter((d) => d.life > 0);

  const events = [];
  const damageTarget = (t, hit, otherMass) => {
    if (t.wrecked || t.hitCd > 0 || hit.speed < 30) return;
    const before = health(t);
    applyDamage(t, hit.point, hit.speed, otherMass);
    t.hitCd = HIT_COOLDOWN;
    const lost = before - health(t);
    if (lost <= 0) return;
    s.damageDealt += lost;
    s.chain++;
    s.comboTimer = COMBO_WINDOW;
    grant(s, Math.round(lost * POINTS_PER_DAMAGE * comboMultiplier(s.chain)));
    detachParts(s, t, hit.point, random);
  };
  const handle = (hit, a, b) => {
    if (!hit || hit.speed < 20) return;
    events.push({ point: hit.point, speed: hit.speed });
    if (a === s.player && !s.immortal) applyDamage(a, hit.point, hit.speed, b.mass, { scale: 0.45 });
    if (a !== s.player) damageTarget(a, hit, b.mass);
    damageTarget(b, hit, a.mass);
  };
  const movers = [s.player, ...s.targets];
  for (let i = 0; i < movers.length; i++) {
    for (let j = i + 1; j < movers.length; j++) handle(collideBodies(movers[i], movers[j]), movers[i], movers[j]);
    const wall = boundsRect(movers[i], ARENA, 0.35);
    if (wall && wall.speed > 40 && i === 0 && !s.immortal) applyDamage(s.player, wall.point, wall.speed, Infinity, { scale: 0.3 });
  }

  for (const t of s.targets) {
    if (!t.wrecked && health(t) <= 0) { t.wrecked = true; s.wrecks++; s.bonus += WRECK_BONUS; }
  }
  if (s.wrecks >= s.targets.length) {
    s.bonus += 100 + Math.round(Math.max(0, s.limit - s.time) * 5);
    s.result = { completed: true, summary: `Arena cleared with ${Math.round(s.limit - s.time)}s to spare!` };
  } else if (health(s.player) <= 0) s.result = { completed: false, summary: `Your car was wrecked after destroying ${s.wrecks}/${s.targets.length}.` };
  else if (s.time >= s.limit) s.result = { completed: false, summary: `Time up. You wrecked ${s.wrecks}/${s.targets.length} targets.` };
  return events;
}

function drawFrame(ctx, s, particles) {
  ctx.fillStyle = "#292524"; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#44403c"; ctx.fillRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
  ctx.strokeStyle = "#facc15"; ctx.lineWidth = 4; ctx.setLineDash([16, 12]); ctx.strokeRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h); ctx.setLineDash([]);
  for (const t of s.targets) {
    if (t.kind === "car") {
      drawCar(ctx, t);
      ctx.save(); ctx.translate(t.x, t.y); ctx.rotate(t.h); ctx.fillStyle = "rgba(2,6,23,0.85)";
      for (const p of t.parts) if (p.gone) ctx.fillRect(p.lx - p.w / 2, p.ly - p.h / 2, p.w, p.h);
      ctx.restore();
    } else drawBox(ctx, t, t.wrecked ? "#57534e" : t.color);
  }
  for (const d of s.debris) { ctx.globalAlpha = clamp(d.life, 0, 1); drawBox(ctx, d, d.color, "#0f172a"); }
  ctx.globalAlpha = 1;
  drawCar(ctx, s.player);
  particles.draw(ctx);
  const mult = comboMultiplier(s.chain);
  if (s.chain > 0) text(ctx, `COMBO x${mult}  (${s.chain} hits)`, W / 2, 40, { size: 22, color: mult > 2 ? "#f97316" : "#fde047", align: "center", weight: "800" });
  drawBar(ctx, 24, 44, 130, 8, health(s.player) / 100, "#22c55e", s.immortal ? "Immortal car" : "Your car");
  drawBar(ctx, W - 154, 44, 130, 8, s.comboTimer / COMBO_WINDOW, "#f97316", "Combo timer");
}

export default { width: W, height: H, create };
