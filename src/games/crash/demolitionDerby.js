import { clamp, createParticles, text, wrapAngle } from "../../platform/draw.js";
import { beep } from "../../platform/sound.js";
import {
  applyDamage, boundsCircle, collideBodies, crashFx, createCar, damageFx, drawBar, drawCar, driveCar, driveInput, health, isObj,
  numSetting, overlay, packBody, pickKey, r2, restoreResult, speedOf, stepFree, toKmh, unpackBody, vehicleFor, VEHICLES, zoneAt,
} from "./crashKit.js";

// Demolition Derby: circular arena, you against 5-7 AI cars that chase and ram. Last car running wins.
// Ram damage depends on closing speed (and which part of the car is hit: rear hits hurt most, front hits least).
export const W = 800;
export const H = 480;
export const CX = 400;
export const CY = 240;
export const RADIUS = 218;
export const TIME_LIMIT = 300;
export const DAMAGE_SCALE = 0.8;
export const POINTS_PER_HEALTH = 3;
export const KILL_BONUS = 200;
export const WIN_BONUS = 500;
const ZONE_MULT = { front: 0.6, rear: 1.5, left: 1, right: 1 };
const AGGRESSION = { easy: { speed: 0.78, turn: 1.6, boost: false }, normal: { speed: 0.9, turn: 2.1, boost: false }, hard: { speed: 1, turn: 2.6, boost: true } };
const AI_COLORS = ["#f87171", "#fbbf24", "#a3e635", "#2dd4bf", "#c084fc", "#f472b6", "#94a3b8"];
const AI_TYPES = ["sedan", "sports", "suv", "pickup", "sedan", "suv", "sports"];

export function newState(settings, random = Math.random) {
  const v = vehicleFor(settings.vehicle);
  const count = Math.round(numSetting(settings.opponents, 6, 5, 7));
  const aggr = AGGRESSION[settings.aggression] ? settings.aggression : "normal";
  const cars = [];
  for (let i = 0; i <= count; i++) {
    const a = Math.PI + (i / (count + 1)) * Math.PI * 2;
    const r = RADIUS - 60;
    const type = i === 0 ? (VEHICLES[settings.vehicle] ? settings.vehicle : "sedan") : AI_TYPES[(i - 1) % AI_TYPES.length];
    const car = createCar(type, CX + Math.cos(a) * r, CY + Math.sin(a) * r, a + Math.PI, { color: i === 0 ? v.color : AI_COLORS[(i - 1) % AI_COLORS.length] });
    Object.assign(car, { id: i, type, wrecked: false, lastHitBy: null, ai: i === 0 ? null : newAi(random) });
    cars.push(car);
  }
  return { cars, aggression: aggr, time: 0, points: 0, bonus: 0, kills: 0, boost: 100, result: null };
}

const ARENA_BOX = { x: [0, W], y: [0, H] };
const newAi = (random) => ({ target: null, retarget: random() * 0.5, stuck: 0, reverse: 0, reverseSteer: 1 });

// Compact save: rounded motion, zone damage, a few dents and the AI timers.
export function packState(s) {
  return {
    aggression: s.aggression, time: r2(s.time), points: Math.round(s.points), bonus: Math.round(s.bonus), kills: s.kills, boost: r2(s.boost), result: s.result,
    cars: s.cars.map((c) => ({
      ...packBody(c), ty: c.type, wr: c.wrecked ? 1 : 0, lh: c.lastHitBy,
      ai: c.ai ? { target: c.ai.target, retarget: r2(c.ai.retarget), stuck: r2(c.ai.stuck), reverse: r2(c.ai.reverse), reverseSteer: c.ai.reverseSteer } : undefined,
    })),
  };
}

export function restoreState(saved, settings, random) {
  const ok = isObj(saved) && Array.isArray(saved.cars) && saved.cars.length >= 6 && saved.cars.length <= 8 && saved.cars.every(isObj);
  const s = newState(ok ? { ...settings, opponents: saved.cars.length - 1 } : settings, random);
  if (!ok) return s;
  s.aggression = pickKey(AGGRESSION, saved.aggression, s.aggression);
  s.cars.forEach((car, i) => {
    const p = saved.cars[i];
    const type = i === 0 ? pickKey(VEHICLES, p.ty, car.type) : car.type;
    if (type !== car.type) {
      const swap = createCar(type, car.x, car.y, car.h, { color: car.color });
      Object.assign(swap, { id: car.id, wrecked: false, lastHitBy: null, ai: car.ai, type });
      s.cars[i] = swap;
    }
    const c = s.cars[i];
    unpackBody(c, p, ARENA_BOX);
    c.wrecked = p.wr === 1;
    c.lastHitBy = Number.isInteger(p.lh) && p.lh >= 0 && p.lh < s.cars.length ? p.lh : null;
    if (c.ai && isObj(p.ai)) {
      overlay(c.ai, p.ai, { retarget: [0, 5], stuck: [0, 5], reverse: [0, 5] });
      c.ai.target = Number.isInteger(p.ai.target) && p.ai.target >= 0 && p.ai.target < s.cars.length ? p.ai.target : null;
      c.ai.reverseSteer = p.ai.reverseSteer === -1 ? -1 : 1;
    }
  });
  overlay(s, saved, { time: [0, TIME_LIMIT * 2], points: [0, 1e6, true], bonus: [0, 1e6, true], kills: [0, s.cars.length, true], boost: [0, 100] });
  s.result = restoreResult(saved.result);
  return s;
}

export const player = (s) => s.cars[0];
export const opponents = (s) => s.cars.slice(1);
export const alive = (c) => !c.wrecked;

function pickTarget(s, car) {
  let best = null, bestScore = Infinity;
  for (const o of s.cars) {
    if (o === car || o.wrecked) continue;
    const score = Math.hypot(o.x - car.x, o.y - car.y) * (o.id === 0 ? 0.7 : 1);
    if (score < bestScore) { bestScore = score; best = o; }
  }
  return best ? best.id : null;
}

// Steering decision for one AI car (pure: returns driveCar controls).
export function aiControls(s, car, dt) {
  const cfg = AGGRESSION[s.aggression];
  const ai = car.ai;
  ai.retarget -= dt;
  if (ai.target == null || ai.retarget <= 0 || s.cars[ai.target]?.wrecked) { ai.target = pickTarget(s, car); ai.retarget = 1.5; }
  const target = ai.target == null ? null : s.cars[ai.target];
  if (ai.reverse > 0) {
    ai.reverse -= dt;
    return { throttle: -1, steer: ai.reverseSteer * -1 };
  }
  if (speedOf(car) < 22 && Math.hypot(car.x - CX, car.y - CY) > RADIUS - 70) ai.stuck += dt; else ai.stuck = Math.max(0, ai.stuck - dt);
  if (ai.stuck > 0.7) { ai.stuck = 0; ai.reverse = 0.9; ai.reverseSteer = car.x > CX ? 1 : -1; }
  let aimX = CX, aimY = CY;
  if (target) { aimX = target.x + target.vx * 0.25; aimY = target.y + target.vy * 0.25; }
  const toCenter = Math.hypot(car.x - CX, car.y - CY) > RADIUS - 45 && (car.vx * (car.x - CX) + car.vy * (car.y - CY)) > 0;
  if (toCenter) { aimX = CX; aimY = CY; }
  const diff = wrapAngle(Math.atan2(aimY - car.y, aimX - car.x) - car.h);
  const dist = Math.hypot(aimX - car.x, aimY - car.y);
  const facing = Math.abs(diff) < 0.3;
  return { throttle: Math.abs(diff) < 1.3 ? cfg.speed : 0.4 * cfg.speed, steer: clamp(diff * cfg.turn, -1, 1), boost: cfg.boost && facing && dist < 220 && dist > 60 };
}

// Applies a ram to a car; returns health lost.
function ram(s, car, hit, otherMass, attacker) {
  if (car.wrecked || hit.speed < 30) return 0;
  const before = health(car);
  const mult = ZONE_MULT[zoneAt(car, hit.point).zone] ?? 1;
  applyDamage(car, hit.point, hit.speed, otherMass, { scale: DAMAGE_SCALE * mult });
  if (attacker) car.lastHitBy = attacker.id;
  return before - health(car);
}

export function step(s, dt, ctrl) {
  if (s.result) return [];
  s.time += dt;
  const me = player(s);
  const boosting = ctrl.boost && s.boost > 0 && !me.wrecked;
  s.boost = clamp(s.boost + (boosting ? -40 : 12) * dt, 0, 100);
  for (const car of s.cars) {
    if (car.wrecked) { stepFree(car, dt, 1.6, 3); continue; }
    if (car.id === 0) driveCar(car, dt, { ...ctrl, boost: boosting });
    else {
      const c = aiControls(s, car, dt);
      driveCar(car, dt, c);
    }
  }
  const events = [];
  for (let i = 0; i < s.cars.length; i++) {
    const a = s.cars[i];
    for (let j = i + 1; j < s.cars.length; j++) {
      const b = s.cars[j];
      const hit = collideBodies(a, b);
      if (!hit || hit.speed < 20) continue;
      events.push({ point: hit.point, speed: hit.speed });
      const lostA = ram(s, a, hit, b.mass, b), lostB = ram(s, b, hit, a.mass, a);
      if (a.id === 0 && lostB > 0) s.points += Math.round(lostB * POINTS_PER_HEALTH);
      if (b.id === 0 && lostA > 0) s.points += Math.round(lostA * POINTS_PER_HEALTH);
    }
    const wall = boundsCircle(a, CX, CY, RADIUS, 0.3);
    if (wall && wall.speed > 40 && !a.wrecked) {
      events.push({ point: wall.point, speed: wall.speed });
      applyDamage(a, wall.point, wall.speed, Infinity, { scale: DAMAGE_SCALE * 0.35 });
    }
  }
  for (const c of s.cars) {
    if (!c.wrecked && health(c) <= 0) {
      c.wrecked = true;
      if (c.id !== 0) { s.kills++; s.bonus += c.lastHitBy === 0 ? KILL_BONUS : 75; }
    }
  }
  if (me.wrecked) s.result = { completed: false, summary: `You were knocked out after ${Math.round(s.time)}s with ${s.kills} cars down.` };
  else if (opponents(s).every((c) => c.wrecked)) {
    s.bonus += WIN_BONUS + Math.round(health(me) * 5);
    s.result = { completed: true, summary: `Last car running! ${Math.round(health(me))}% health left.` };
  } else if (s.time >= TIME_LIMIT) s.result = { completed: false, summary: `Time up with ${opponents(s).filter(alive).length} rivals still running.` };
  return events;
}

export function create({ settings = {}, saved, random = Math.random } = {}) {
  const particles = createParticles(260);
  const s = restoreState(saved, settings, random);
  const game = {
    level: 1,
    over: s.result ?? null,
    get score() { return s.points + s.bonus; },
    state: s,
    hud: () => [
      { label: "Health", value: `${Math.round(health(player(s)))}%` },
      { label: "Rivals", value: opponents(s).filter(alive).length },
      { label: "Boost", value: `${Math.round(s.boost)}%` },
      { label: "Speed", value: `${Math.round(toKmh(speedOf(player(s))))} km/h` },
    ],
    snapshot: () => packState(s),
    update(dt, input) {
      if (game.over) return;
      const events = step(s, dt, driveInput(input.down));
      for (const e of events) {
        crashFx(particles, e.point, e.speed, random);
        if (e.speed > 80) beep(60 + Math.min(e.speed, 300) * 0.25, 0.1, { type: "sawtooth" });
      }
      for (const c of s.cars) damageFx(particles, c, dt, random);
      particles.update(dt);
      game.over = s.result;
    },
    render(ctx) { drawFrame(ctx, s, particles); },
  };
  return game;
}

function drawFrame(ctx, s, particles) {
  ctx.fillStyle = "#1c1917"; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#57534e"; ctx.beginPath(); ctx.arc(CX, CY, RADIUS, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#a16207"; ctx.lineWidth = 3; ctx.setLineDash([10, 10]); ctx.beginPath(); ctx.arc(CX, CY, RADIUS * 0.55, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  ctx.strokeStyle = "#facc15"; ctx.lineWidth = 8; ctx.beginPath(); ctx.arc(CX, CY, RADIUS + 4, 0, Math.PI * 2); ctx.stroke();
  for (const c of s.cars) {
    drawCar(ctx, c);
    if (!c.wrecked && c.id !== 0) drawBar(ctx, c.x - 16, c.y - 26, 32, 4, health(c) / 100, "#ef4444");
  }
  drawCar(ctx, player(s));
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(player(s).x, player(s).y, 22, 0, Math.PI * 2); ctx.stroke();
  particles.draw(ctx);
  drawBar(ctx, 16, 28, 140, 10, health(player(s)) / 100, "#22c55e", "Your car");
  drawBar(ctx, 16, 62, 140, 8, s.boost / 100, "#38bdf8", "Boost");
  text(ctx, `Knockouts: ${s.kills}`, W - 16, 28, { size: 14, color: "#fde047", align: "right" });
}

export default { width: W, height: H, create };
