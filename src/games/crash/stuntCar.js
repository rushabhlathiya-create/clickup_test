import { clamp, createParticles, text, wrapAngle } from "../../platform/draw.js";
import { beep } from "../../platform/sound.js";
import { createRandom } from "../../platform/random.js";
import { isObj, numSetting, overlay, pickKey, restoreResult } from "./crashKit.js";

// Stunt Car Simulator: side-view ramps, kickers and quarter-pipe "loops" over gaps. Control the car's rotation in the air,
// chain flips and big air into a combo, and land on your wheels - bad landings crash the car.
export const W = 800;
export const H = 480;
export const GRAVITY = 430;
const SLOPE_GRAVITY = 0.45; // share of gravity that acts along a ramp (arcade-friendly climbing)
const BASE_Y = 360;
const PIT_Y = BASE_Y + 130;
const WHEELBASE = 54;
const WHEEL_R = 12;
const RIDE = 16;
export const AIR_MIN = 0.35;
export const FLIP_POINTS = 200;
export const AIR_POINTS = 60;
export const MAX_AIR_SCORED = 3;
export const MAX_FLIPS_SCORED = 3;
export const FINISH_BONUS = 500;
export const LIFE_BONUS = 100;
const STEP = 20;
const STEEP_DROP = 1; // terrain slope (rad) above which the car cannot stay on the ground

export const VEHICLES = {
  coupe: { label: "Stunt coupe", top: 380, accel: 250, spin: 5.2, tolerance: 0.5, color: "#ef4444" },
  monster: { label: "Monster truck", top: 330, accel: 210, spin: 3.6, tolerance: 0.8, color: "#22c55e" },
  buggy: { label: "Dune buggy", top: 400, accel: 270, spin: 5.8, tolerance: 0.45, color: "#f59e0b" },
  muscle: { label: "Muscle car", top: 440, accel: 230, spin: 4.2, tolerance: 0.55, color: "#3b82f6" },
};
export const vehicleOptions = Object.entries(VEHICLES).map(([value, v]) => ({ value, label: v.label }));
const DIFFICULTY = { easy: { jumps: 6, gap: 0.35 }, normal: { jumps: 9, gap: 0.5 }, hard: { jumps: 12, gap: 0.65 } };

// ----- course -------------------------------------------------------------------------------

// Terrain is a polyline sampled every STEP px; pits have a floor at PIT_Y.
export function buildCourse(difficulty, random) {
  const cfg = DIFFICULTY[difficulty] ?? DIFFICULTY.normal;
  const points = [{ x: 0, y: BASE_Y }];
  const jumps = [];
  const cur = { x: 0, y: BASE_Y };
  const add = (x, y) => { cur.x = x; cur.y = y; points.push({ x, y }); };
  const flat = (len) => { for (let d = STEP; d <= len; d += STEP) add(cur.x + STEP, cur.y); };
  const ramp = (len, rise, power) => {
    const x0 = cur.x, y0 = cur.y;
    for (let d = STEP; d <= len + 0.001; d += STEP) add(x0 + d, y0 - rise * Math.pow(d / len, power));
  };
  const fall = (len, toY) => {
    const x0 = cur.x, y0 = cur.y;
    for (let d = STEP; d <= len + 0.001; d += STEP) add(x0 + d, lerpY(y0, toY, d / len));
  };
  flat(500);
  for (let i = 0; i < cfg.jumps; i++) {
    flat(260 + random() * 160);
    const quarter = random() < 0.4 + (cfg.gap - 0.35) * 0.5;
    const rise = quarter ? 130 + random() * 60 : 55 + random() * 35;
    const len = quarter ? 140 : 160 + random() * 40;
    const power = quarter ? 2 : 1.15;
    const start = cur.x;
    ramp(len, rise, power);
    const launchAngle = Math.atan2(rise * power / len, 1);
    const gap = Math.round(estimateRange(launchAngle, quarter ? 300 : 320) * cfg.gap / STEP) * STEP;
    const lipX = cur.x, lipY = cur.y;
    add(cur.x + 2, PIT_Y);
    add(lipX + gap, PIT_Y);
    const landTop = lipY + rise * (quarter ? 0.1 : 0.2);
    add(lipX + gap + 2, landTop);
    fall(rise * 3.2 + 80, BASE_Y);
    jumps.push({ start, lipX, lipY, gap, landX: lipX + gap, quarter, launchAngle });
  }
  flat(400);
  return { points, jumps, finishX: cur.x - 120, length: cur.x };
}

const lerpY = (a, b, t) => a + (b - a) * (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t));

export function estimateRange(angle, speed) {
  return (speed * speed * Math.sin(2 * angle)) / GRAVITY * 0.9;
}

export function heightAt(course, x) {
  const p = course.points;
  if (x <= p[0].x) return p[0].y;
  if (x >= p[p.length - 1].x) return p[p.length - 1].y;
  let lo = 0, hi = p.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (p[mid].x <= x) lo = mid; else hi = mid; }
  const t = (x - p[lo].x) / (p[hi].x - p[lo].x || 1);
  return p[lo].y + (p[hi].y - p[lo].y) * t;
}

export const slopeAt = (course, x) => Math.atan2(heightAt(course, x + WHEELBASE / 2) - heightAt(course, x - WHEELBASE / 2), WHEELBASE);
const groundCenterY = (course, x) => (heightAt(course, x + WHEELBASE / 2) + heightAt(course, x - WHEELBASE / 2)) / 2 - RIDE;

// ----- state ---------------------------------------------------------------------------------

export function newState(settings = {}, random = Math.random) {
  const v = VEHICLES[settings.vehicle] ? settings.vehicle : "coupe";
  const difficulty = DIFFICULTY[settings.difficulty] ? settings.difficulty : "normal";
  const s = {
    seed: Math.floor(random() * 2147483647), vehicle: v, difficulty, assist: settings.assist === true || settings.assist === "true",
    x: 120, y: BASE_Y - RIDE, angle: 0, speed: 0, vx: 0, vy: 0, omega: 0, air: null, fuel: 100, time: 0,
    lives: Math.round(numSetting(settings.lives, 3, 1, 5)), checkpoint: 120, chain: 0, bestX: 120,
    distance: 0, trickScore: 0, bonus: 0, jumpsLanded: 0, crashes: 0, lastTrick: null, result: null,
  };
  return s;
}

export const comboMultiplier = (chain) => clamp(1 + Math.floor(chain / 2), 1, 3);
export const computeScore = (s) => s.distance + s.trickScore + s.bonus;

// Scores a finished jump (pure): returns { points, flips, label }.
export function scoreJump({ airTime, flips, flipDir, jumpLength, quality, chain }) {
  if (airTime < AIR_MIN) return { points: 0, flips: 0, label: "" };
  const base = Math.round(Math.min(airTime, MAX_AIR_SCORED) * AIR_POINTS) + Math.min(flips, MAX_FLIPS_SCORED) * FLIP_POINTS + Math.min(60, Math.round(jumpLength / 6));
  const mult = comboMultiplier(chain);
  const points = quality === "rough" ? Math.round(base * 0.25) : base * mult;
  const flipText = flips > 0 ? `${flips > 1 ? `${flips}x ` : ""}${flipDir < 0 ? "Backflip" : "Frontflip"}` : "Big air";
  return { points, flips, label: `${quality === "perfect" ? "Perfect! " : ""}${flipText} +${points}${mult > 1 && quality !== "rough" ? ` (x${mult})` : ""}` };
}

// Classifies a landing from the angle between the car and the ground.
export function landingQuality(diff, tolerance) {
  const d = Math.abs(diff);
  if (d <= 0.2) return "perfect";
  if (d <= tolerance) return "good";
  if (d <= tolerance + 0.35) return "rough";
  return "crash";
}

function respawn(s, course) {
  s.x = s.checkpoint;
  s.y = groundCenterY(course, s.x);
  s.angle = slopeAt(course, s.x);
  s.speed = VEHICLES[s.vehicle].top * 0.9; s.air = null; s.omega = 0; s.chain = 0;
}

// One simulation step. ctrl: { throttle, brake, rot (-1 backflip .. 1 frontflip), boost }.
export function step(s, dt, ctrl, course) {
  if (s.result) return [];
  s.time += dt;
  const v = VEHICLES[s.vehicle];
  const events = [];
  if (s.lastTrick) { s.lastTrick.t -= dt; if (s.lastTrick.t <= 0) s.lastTrick = null; }
  const boosting = ctrl.boost && s.fuel > 0;
  s.fuel = clamp(s.fuel + (boosting ? -35 : s.air ? 0 : 8) * dt, 0, 100);

  if (!s.air) {
    const theta = slopeAt(course, s.x);
    const top = v.top * (boosting ? 1.25 : 1);
    s.speed += (ctrl.throttle > 0 ? ctrl.throttle * v.accel * (boosting ? 1.8 : 1) * clamp(1 - s.speed / top, 0, 1) : 0) * dt;
    s.speed += GRAVITY * SLOPE_GRAVITY * Math.sin(theta) * dt;
    s.speed -= s.speed * 0.12 * dt;
    if (ctrl.brake) s.speed -= Math.sign(s.speed) * Math.min(Math.abs(s.speed), 380 * dt);
    s.speed = clamp(s.speed, -90, top * 1.1);
    const nx = s.x + s.speed * Math.cos(theta) * dt;
    const ny = groundCenterY(course, nx);
    const vyGround = s.speed * Math.sin(theta);
    const yBall = s.y + vyGround * dt + 0.5 * GRAVITY * dt * dt;
    // Take off when the ground drops away: at speed, or whenever the terrain ahead is a steep drop (a lip taken slowly still falls).
    if (ny - yBall > 1.5 && (s.speed > 60 || slopeAt(course, nx) > STEEP_DROP)) {
      s.air = { startX: nx, time: 0, rot: 0, startAngle: theta };
      s.vx = s.speed * Math.cos(theta); s.vy = vyGround;
      s.x = nx; s.y = yBall; s.angle = theta; s.omega = 0;
      events.push({ type: "takeoff" });
    } else {
      s.x = nx; s.y = ny; s.angle = slopeAt(course, nx);
      if (Math.abs(s.angle) < 0.15 && heightAt(course, nx) < PIT_Y - 40 && nx > s.checkpoint + 150) s.checkpoint = nx;
    }
  } else {
    const a = s.air;
    s.vy += GRAVITY * dt;
    s.x += s.vx * dt; s.y += s.vy * dt;
    const target = ctrl.rot * v.spin;
    if (ctrl.rot) s.omega += (target - s.omega) * Math.min(1, 7 * dt);
    else if (s.assist && a.time > 0.3) s.omega += (clamp(wrapAngle(slopeAt(course, s.x) - s.angle) * 2.2, -2.5, 2.5) - s.omega) * Math.min(1, 2.5 * dt);
    else s.omega = s.omega * Math.exp(-0.12 * dt) + clamp(wrapAngle(Math.atan2(s.vy, s.vx) - s.angle) * 0.9, -1.5, 1.5) * dt;
    s.angle += s.omega * dt; a.rot += s.omega * dt; a.time += dt;
    const c = Math.cos(s.angle), sn = Math.sin(s.angle);
    const wheels = [[s.x - c * WHEELBASE / 2, s.y - sn * WHEELBASE / 2], [s.x + c * WHEELBASE / 2, s.y + sn * WHEELBASE / 2]];
    const roof = [s.x + sn * 22, s.y - c * 22];
    const touching = wheels.some(([wx, wy]) => wy + WHEEL_R >= heightAt(course, wx)) || roof[1] >= heightAt(course, roof[0]);
    if (touching && s.vy > 0) {
      const theta = slopeAt(course, s.x);
      const diff = wrapAngle(s.angle - theta);
      let quality = landingQuality(diff, v.tolerance);
      const roofFirst = roof[1] >= heightAt(course, roof[0]) && Math.abs(diff) > 1.2;
      const inPit = heightAt(course, s.x) > PIT_Y - 25;
      const impact = Math.abs(s.vx * Math.sin(theta) - s.vy * Math.cos(theta));
      if (roofFirst || inPit || impact > 950) quality = "crash";
      events.push(...land(s, course, a, theta, diff, quality, inPit));
    }
  }
  s.distance = Math.floor(Math.max(s.bestX = Math.max(s.bestX, s.x), 0) / 25);
  if (s.x >= course.finishX && !s.air && !s.result) {
    s.bonus += FINISH_BONUS + s.lives * LIFE_BONUS;
    s.result = { completed: true, summary: `Course complete with ${s.lives} lives left and ${s.jumpsLanded} jumps landed.` };
  }
  return events;
}

function land(s, course, a, theta, diff, quality, inPit) {
  const events = [];
  if (quality === "crash") {
    s.crashes++; s.lives--; s.chain = 0; s.air = null;
    events.push({ type: "crash", x: s.x, y: s.y });
    s.lastTrick = { label: inPit ? "Fell short!" : "Crashed!", t: 1.6 };
    if (s.lives <= 0) s.result = { completed: false, summary: `Out of lives after ${s.jumpsLanded} jumps (${Math.round(s.bestX / 10)} m).` };
    else respawn(s, course);
    return events;
  }
  const net = s.angle - theta - diff;
  const flips = Math.abs(Math.round(net / (Math.PI * 2)));
  const flipDir = Math.sign(net) || 1;
  const chainAfter = quality === "rough" ? 0 : s.chain + (a.time >= AIR_MIN ? 1 : 0);
  const result = scoreJump({ airTime: a.time, flips, flipDir, jumpLength: s.x - a.startX, quality, chain: quality === "rough" ? 0 : s.chain + 1 });
  s.trickScore += result.points;
  if (result.label) s.lastTrick = { label: result.label, t: 1.8 };
  if (a.time >= AIR_MIN) s.jumpsLanded++;
  s.chain = chainAfter;
  const factor = quality === "perfect" ? 1 : quality === "good" ? 0.85 : 0.55;
  s.speed = Math.max(0, (s.vx * Math.cos(theta) + s.vy * Math.sin(theta)) * factor * clamp(Math.cos(diff), 0.4, 1));
  s.angle = theta; s.omega = 0; s.air = null;
  s.y = groundCenterY(course, s.x);
  events.push({ type: "land", quality, flips });
  return events;
}

// Validates a save on top of fresh defaults. The caller settles the car on the terrain (see settle).
export function restoreState(saved, settings, random) {
  const s = newState(settings, random);
  if (!isObj(saved)) return s;
  s.vehicle = pickKey(VEHICLES, saved.vehicle, s.vehicle);
  s.difficulty = pickKey(DIFFICULTY, saved.difficulty, s.difficulty);
  if (typeof saved.assist === "boolean") s.assist = saved.assist;
  overlay(s, saved, {
    seed: [0, 2147483647, true], x: [0, 1e6], checkpoint: [0, 1e6], bestX: [0, 1e6], fuel: [0, 100], time: [0, 1e5], lives: [1, 5, true], chain: [0, 1e4, true],
    distance: [0, 1e5, true], trickScore: [0, 1e7, true], bonus: [0, 1e7, true], jumpsLanded: [0, 1e4, true], crashes: [0, 1e4, true], speed: [-90, 600],
  });
  const t = saved.lastTrick;
  s.lastTrick = isObj(t) && typeof t.label === "string" && Number.isFinite(t.t) ? { label: t.label.slice(0, 40), t: Math.max(0, Math.min(3, t.t)) } : null;
  s.result = restoreResult(saved.result);
  return s;
}

export function create({ settings = {}, saved, random = Math.random } = {}) {
  const s = restoreState(saved, settings, random);
  const course = buildCourse(s.difficulty, createRandom(s.seed));
  if (isObj(saved)) {
    // Resume on solid ground at the checkpoint, inside the course.
    s.checkpoint = clamp(s.checkpoint, 0, course.finishX);
    s.x = clamp(s.x, 0, course.finishX);
    s.bestX = Math.max(s.bestX, s.x);
    s.air = null; s.vx = 0; s.vy = 0; s.omega = 0;
    s.y = groundCenterY(course, s.x);
    s.angle = slopeAt(course, s.x);
  }
  const particles = createParticles(160);
  const game = {
    level: 1,
    over: s.result ?? null,
    get score() { return computeScore(s); },
    state: s,
    course,
    hud: () => [
      { label: "Speed", value: `${Math.round(Math.abs(s.speed || Math.hypot(s.vx, s.vy)) * 0.36)} km/h` },
      { label: "Combo", value: `x${comboMultiplier(s.chain + 1)}` },
      { label: "Lives", value: s.lives },
      { label: "Nitro", value: `${Math.round(s.fuel)}%` },
    ],
    snapshot: () => JSON.parse(JSON.stringify({ ...s, air: null, vx: 0, vy: 0, speed: 200, y: groundSafeY(s, course), angle: 0, x: s.checkpoint })),
    update(dt, input) {
      if (game.over) return;
      const d = input.down;
      const events = step(s, dt, { throttle: d.up ? 1 : 0, brake: d.down, rot: (d.right ? 1 : 0) - (d.left ? 1 : 0), boost: d.boost }, course);
      for (const e of events) {
        if (e.type === "crash") { particles.burst(e.x, e.y, 36, { speed: 220, life: 0.9, color: "#fb923c", gravity: 300 }, random); beep(80, 0.3, { type: "sawtooth" }); }
        if (e.type === "land") { particles.burst(s.x, s.y + 14, 10, { speed: 90, life: 0.4, color: "#cbd5e1", gravity: 200 }, random); beep(e.quality === "rough" ? 120 : 520, 0.08); }
      }
      particles.update(dt);
      game.over = s.result;
    },
    render(ctx) { drawFrame(ctx, s, course, particles); },
  };
  return game;
}

// Saved games resume on solid ground at the last checkpoint.
function groundSafeY(s, course) { return groundCenterY(course, s.checkpoint); }

function drawFrame(ctx, s, course, particles) {
  const v = VEHICLES[s.vehicle];
  const camX = s.x - 240, camY = clamp(s.y - 280, -320, 0);
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#0c4a6e"); sky.addColorStop(1, "#7dd3fc");
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(-camX, -camY);
  ctx.fillStyle = "#3f2d1b";
  ctx.beginPath(); ctx.moveTo(camX, H + 400);
  const pts = course.points;
  for (const p of pts) if (p.x >= camX - STEP && p.x <= camX + W + STEP) ctx.lineTo(p.x, p.y);
  ctx.lineTo(camX + W + STEP, H + 400); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#a16207"; ctx.lineWidth = 4; ctx.beginPath();
  let first = true;
  for (const p of pts) if (p.x >= camX - STEP && p.x <= camX + W + STEP) { if (first) { ctx.moveTo(p.x, p.y); first = false; } else ctx.lineTo(p.x, p.y); }
  ctx.stroke();
  ctx.fillStyle = "#f8fafc"; ctx.fillRect(course.finishX, BASE_Y - 90, 6, 90);
  ctx.fillStyle = "#16a34a"; ctx.fillRect(course.finishX + 6, BASE_Y - 90, 40, 24);
  particles.draw(ctx);
  ctx.translate(s.x, s.y);
  ctx.rotate(s.angle);
  ctx.fillStyle = v.color; ctx.fillRect(-32, -14, 64, 18);
  ctx.fillStyle = "#bae6fd"; ctx.fillRect(-10, -26, 22, 13);
  ctx.fillStyle = v.color; ctx.fillRect(-12, -28, 26, 4);
  ctx.fillStyle = "#0f172a";
  for (const wx of [-WHEELBASE / 2, WHEELBASE / 2]) { ctx.beginPath(); ctx.arc(wx, 4, WHEEL_R, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
  if (s.lastTrick) text(ctx, s.lastTrick.label, W / 2, 90, { size: 26, color: s.lastTrick.label.startsWith("Crash") || s.lastTrick.label.startsWith("Fell") ? "#f87171" : "#fde047", align: "center", weight: "800" });
  if (s.air) text(ctx, `Air ${s.air.time.toFixed(1)}s  Rotation ${(Math.abs(s.air.rot) / (Math.PI * 2)).toFixed(1)}`, W / 2, 50, { size: 16, color: "#fff", align: "center" });
}

export default { width: W, height: H, create };
