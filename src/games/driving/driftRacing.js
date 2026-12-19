import { clamp, createParticles, text, wrapAngle } from "../../platform/draw.js";
import { beep } from "../../platform/sound.js";
import { isNum, isObj, overlay } from "./restore.js";

// Drift Racing: top-down car with lateral-velocity physics on a closed walled circuit.
// Drift points = slip angle x speed x combo multiplier. A chain is banked once you straighten out
// and is lost if you hit a wall. Completing a lap adds a bonus. The run is timed.
export const W = 800;
export const H = 480;
export const CAR_RADIUS = 10;
export const LAP_BONUS = 150;
export const DRIFT_MIN_SLIP = 0.3; // radians (about 17 degrees)
export const DRIFT_MIN_SPEED = 90;
export const MAX_COMBO = 5;
export const BANK_DELAY = 0.5;

export const VEHICLES = {
  rwd: { label: "RWD drifter", power: 230, top: 260, grip: 8, handGrip: 1.6, oversteer: 0.45, steer: 2.7, color: "#f472b6" },
  awd: { label: "AWD rally", power: 260, top: 270, grip: 10, handGrip: 2.4, oversteer: 0.15, steer: 2.4, color: "#38bdf8" },
  muscle: { label: "Muscle car", power: 300, top: 285, grip: 7, handGrip: 1.4, oversteer: 0.6, steer: 2.2, color: "#fb923c" },
};
const TRACK_SHAPES = {
  speedway: { label: "Speedway", amp: 0, lobes: 2, rx: 290, ry: 150, half: 62 },
  clover: { label: "Clover", amp: 0.17, lobes: 3, rx: 270, ry: 138, half: 58 },
  twisty: { label: "Twisty", amp: 0.2, lobes: 5, rx: 275, ry: 140, half: 56 },
};
export const DURATIONS = [60, 90, 120];

// Closed centre line sampled at 96 points. Shape: ellipse radius modulated by `lobes`.
export function buildTrack(kind) {
  const t = TRACK_SHAPES[kind] ?? TRACK_SHAPES.speedway;
  const count = 96;
  const points = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const r = 1 + t.amp * Math.cos(t.lobes * a);
    points.push({ x: W / 2 + Math.cos(a) * t.rx * r, y: H / 2 + Math.sin(a) * t.ry * r });
  }
  return { points, half: t.half, name: t.label };
}

// Closest point on the centre line: distance, fractional segment index, outward unit normal.
export function trackFrame(track, x, y) {
  const pts = track.points, n = pts.length;
  let best = { d: Infinity, t: 0, nx: 0, ny: 0, cx: 0, cy: 0 };
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const dx = b.x - a.x, dy = b.y - a.y;
    const f = clamp(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy), 0, 1);
    const cx = a.x + dx * f, cy = a.y + dy * f;
    const d = Math.hypot(x - cx, y - cy);
    if (d < best.d) best = { d, t: i + f, cx, cy, nx: d ? (x - cx) / d : 0, ny: d ? (y - cy) / d : 0 };
  }
  return best;
}

export function createState(track, duration) {
  const p0 = track.points[0], p1 = track.points[1];
  return {
    x: p0.x, y: p0.y, angle: Math.atan2(p1.y - p0.y, p1.x - p0.x), vx: 0, vy: 0, steer: 0,
    timeLeft: duration, banked: 0, pending: 0, combo: 1, driftTime: 0, calm: 0,
    cum: 0, lastT: 0, laps: 0, lapPoints: 0, walls: 0, wallCool: 0, slip: 0, bestChain: 0, drifting: false,
  };
}

const MAX_LAPS = 1000;

// Validates a save on top of a fresh state; lap bonus points are derived from the lap count, never trusted.
export function restoreState(saved, track, duration) {
  const s = createState(track, duration);
  if (!isObj(saved)) return s;
  const n = track.points.length;
  overlay(s, saved, {
    x: [0, W], y: [0, H], vx: [-1000, 1000], vy: [-1000, 1000], steer: [-1, 1], timeLeft: [0, Math.max(...DURATIONS)], banked: [0, 1e6], pending: [0, 1e5],
    combo: [1, MAX_COMBO, true], driftTime: [0, 1e4], calm: [0, 100], lastT: [0, n - 1e-6], laps: [0, MAX_LAPS, true], walls: [0, 1e6, true], wallCool: [0, 1],
    bestChain: [0, 1e6], slip: [0, Math.PI],
  });
  if (isNum(saved.angle)) s.angle = wrapAngle(saved.angle);
  s.drifting = saved.drifting === true;
  s.lapPoints = s.laps * LAP_BONUS;
  s.cum = isNum(saved.cum) ? clamp(saved.cum, -n * 2, n * (s.laps + 1) - 1e-6) : s.laps * n;
  return s;
}

export const driftScore = (s) => Math.floor(s.banked + s.lapPoints);

export function create({ settings = {}, saved } = {}) {
  const v = VEHICLES[settings.vehicle] ?? VEHICLES.rwd;
  const track = buildTrack(settings.track);
  const duration = DURATIONS.includes(Number(settings.duration)) ? Number(settings.duration) : 90;
  const s = restoreState(saved, track, duration);
  const particles = createParticles(260);
  const game = {
    level: 1,
    over: null,
    state: s,
    get score() { return driftScore(s); },
    hud: () => [
      { label: "Time", value: `${Math.ceil(s.timeLeft)}s` },
      { label: "Chain", value: `${Math.floor(s.pending)} x${s.combo}` },
      { label: "Laps", value: s.laps },
      { label: "Speed", value: `${Math.round(Math.hypot(s.vx, s.vy) * 0.4)} km/h` },
    ],
    snapshot: () => JSON.parse(JSON.stringify(s)),
    update(dt, input) {
      if (game.over) return;
      step(s, dt, input.down, v, track, game, particles);
      particles.update(dt);
    },
    render(ctx) { drawFrame(ctx, s, v, track, particles, game); },
  };
  return game;
}

// One simulation step (exported for tests).
export function step(s, dt, keys, v, track, game, particles) {
  s.timeLeft = Math.max(0, s.timeLeft - dt);
  s.wallCool = Math.max(0, s.wallCool - dt);
  const fx = Math.cos(s.angle), fy = Math.sin(s.angle), rx = -fy, ry = fx;
  let vF = s.vx * fx + s.vy * fy, vL = s.vx * rx + s.vy * ry;
  const handbrake = !!(keys.brake || keys.action);

  // Longitudinal: throttle, brake / reverse, drag.
  if (keys.up && vF < v.top) vF += v.power * dt;
  if (keys.down) vF -= (vF > 0 ? v.power * 1.6 : v.power * 0.6) * dt;
  vF = Math.max(vF, -v.top * 0.35);
  vF -= vF * 0.35 * dt;
  if (handbrake) vF *= Math.exp(-0.6 * dt);

  // Steering: smoothed wheel angle, yaw rate scales with forward speed.
  const dir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  s.steer += clamp(dir - s.steer, -6 * dt, 6 * dt);
  const speedRatio = clamp(Math.abs(vF) / v.top, 0, 1);
  const yaw = s.steer * v.steer * clamp(Math.abs(vF) / 100, 0, 1) * (1 - 0.25 * speedRatio) * Math.sign(vF || 1) * dt;

  // Tyre grip pulls lateral velocity to zero; handbrake and power-on oversteer weaken it.
  let grip = handbrake ? v.handGrip : v.grip * (1 - (keys.up ? v.oversteer * speedRatio : 0));
  grip = Math.max(grip, 0.5);
  vL *= Math.exp(-grip * dt);

  // Rebuild the world velocity in the old basis, then rotate the body: velocity does not turn with the car.
  s.vx = fx * vF + rx * vL;
  s.vy = fy * vF + ry * vL;
  s.angle = wrapAngle(s.angle + yaw);
  const nfx = Math.cos(s.angle), nfy = Math.sin(s.angle);
  s.x += s.vx * dt;
  s.y += s.vy * dt;

  // Walls: stay within the road edge, bounce, lose the chain.
  const f = trackFrame(track, s.x, s.y);
  const limit = track.half - CAR_RADIUS;
  if (f.d > limit) {
    s.x = f.cx + f.nx * limit;
    s.y = f.cy + f.ny * limit;
    const vn = s.vx * f.nx + s.vy * f.ny;
    if (vn > 0) { s.vx -= 1.3 * vn * f.nx; s.vy -= 1.3 * vn * f.ny; }
    s.vx *= 0.7; s.vy *= 0.7;
    if (s.wallCool <= 0) {
      s.wallCool = 0.4;
      s.walls++;
      s.pending = 0; s.combo = 1; s.driftTime = 0; s.calm = 0;
      particles?.burst(s.x, s.y, 12, { speed: 120, life: 0.4, color: "#fde68a" });
      beep(110, 0.12, { type: "sawtooth" });
    }
  }

  // Drift scoring.
  const speed = Math.hypot(s.vx, s.vy);
  const nvF = s.vx * nfx + s.vy * nfy, nvL = -s.vx * nfy + s.vy * nfx;
  s.slip = speed > 1 ? Math.atan2(Math.abs(nvL), Math.max(Math.abs(nvF), 1)) : 0;
  s.drifting = speed >= DRIFT_MIN_SPEED && s.slip >= DRIFT_MIN_SLIP && nvF > 0;
  if (s.drifting) {
    s.calm = 0;
    s.driftTime += dt;
    s.combo = Math.min(MAX_COMBO, 1 + Math.floor(s.driftTime / 1.5));
    s.pending += Math.min(s.slip, 1.2) * speed * 0.1 * s.combo * dt;
    particles?.spawn({ x: s.x - nfx * 8, y: s.y - nfy * 8, vx: -s.vx * 0.1, vy: -s.vy * 0.1, life: 0.6, size: 5, color: "#cbd5e1" });
  } else if (s.pending > 0) {
    s.calm += dt;
    if (s.calm >= BANK_DELAY) bankChain(s);
  }

  // Lap progress along the centre line (wrong-way driving subtracts).
  const n = track.points.length;
  let delta = f.t - s.lastT;
  if (delta > n / 2) delta -= n; else if (delta < -n / 2) delta += n;
  s.lastT = f.t;
  s.cum += delta;
  const gained = clamp(Math.floor(s.cum / n) - s.laps, 0, 3); // at most a few laps per update, whatever cum holds
  if (gained > 0) { s.laps += gained; s.lapPoints += gained * LAP_BONUS; beep(660, 0.15); }

  if (s.timeLeft <= 0) {
    bankChain(s);
    game.over = { completed: false, summary: `Time up: ${driftScore(s)} points, ${s.laps} laps, best chain ${Math.floor(s.bestChain)}, ${s.walls} wall hits.` };
  }
}

export function bankChain(s) {
  s.banked += s.pending;
  s.bestChain = Math.max(s.bestChain, s.pending);
  s.pending = 0; s.combo = 1; s.driftTime = 0; s.calm = 0;
}

function drawFrame(ctx, s, v, track, particles, game) {
  ctx.fillStyle = "#14201a";
  ctx.fillRect(0, 0, W, H);
  const path = new Path2D();
  track.points.forEach((p, i) => (i ? path.lineTo(p.x, p.y) : path.moveTo(p.x, p.y)));
  path.closePath();
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#e11d48";
  ctx.lineWidth = track.half * 2 + 8;
  ctx.stroke(path);
  ctx.strokeStyle = "#f8fafc";
  ctx.setLineDash([16, 16]);
  ctx.lineWidth = track.half * 2 + 8;
  ctx.stroke(path);
  ctx.setLineDash([]);
  ctx.strokeStyle = "#2a2f3a";
  ctx.lineWidth = track.half * 2;
  ctx.stroke(path);
  ctx.strokeStyle = "rgba(250,250,250,0.25)";
  ctx.setLineDash([14, 18]);
  ctx.lineWidth = 2;
  ctx.stroke(path);
  ctx.setLineDash([]);
  const p0 = track.points[0], p1 = track.points[1];
  const sa = Math.atan2(p1.y - p0.y, p1.x - p0.x);
  ctx.save();
  ctx.translate(p0.x, p0.y);
  ctx.rotate(sa);
  for (let k = 0; k < 6; k++) { ctx.fillStyle = k % 2 ? "#f8fafc" : "#0f172a"; ctx.fillRect(-3, -track.half + k * (track.half / 3), 6, track.half / 3); }
  ctx.restore();
  particles.draw(ctx);
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.rotate(s.angle);
  ctx.fillStyle = v.color;
  ctx.fillRect(-14, -8, 28, 16);
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(-3, -6, 10, 12);
  ctx.fillStyle = "#fef08a";
  ctx.fillRect(12, -7, 3, 4);
  ctx.fillRect(12, 3, 3, 4);
  ctx.restore();
  if (s.pending > 0) {
    text(ctx, `DRIFT +${Math.floor(s.pending)}`, W / 2, 44, { size: 26, color: s.drifting ? "#fbbf24" : "#94a3b8", align: "center", weight: "800" });
    text(ctx, `x${s.combo}`, W / 2, 68, { size: 18, color: "#f472b6", align: "center" });
  } else if (s.wallCool > 0) text(ctx, "CRASH - CHAIN LOST", W / 2, 44, { size: 22, color: "#f87171", align: "center", weight: "800" });
  if (game.over) text(ctx, "TIME UP", W / 2, H / 2, { size: 48, color: "#fbbf24", align: "center", weight: "800" });
}

export default { width: W, height: H, create };
