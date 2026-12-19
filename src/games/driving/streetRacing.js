import { clamp, createParticles, roundRect, text } from "../../platform/draw.js";
import { beep } from "../../platform/sound.js";
import { isNum, isObj, overlay } from "./restore.js";

// Street Racing: night city street, six cars, fixed track length. Finish in the top 3 to complete the run.
// Score = progress points while racing + finishing-place points + a time bonus once the line is crossed.
export const W = 800;
export const H = 480;
export const TRACK_LENGTH = 4500; // world units; 1 unit = PX screen pixels along the road
export const TIME_LIMIT = 150;
export const PAR_TIME = 75;
export const COUNTDOWN = 3;
export const LANES = 4;
const PX = 4;
const ROAD_X = 190, ROAD_W = 420, LANE_W = ROAD_W / LANES;
const CAR_W = 32, CAR_H = 62, CAR_LEN = CAR_H / PX;
const PLAYER_Y = H - 120;
const PLACE_POINTS = [1000, 700, 480, 300, 160, 60];
export const laneX = (lane) => ROAD_X + LANE_W * (lane + 0.5);

export const VEHICLES = {
  tuner: { label: "Tuner", top: 74, accel: 30, steer: 300, color: "#22d3ee" },
  muscle: { label: "Muscle car", top: 80, accel: 22, steer: 235, color: "#f59e0b" },
  gt: { label: "GT coupe", top: 77, accel: 26, steer: 270, color: "#ef4444" },
};
export const DIFFICULTY = {
  rookie: { label: "Rookie", pace: 0.85 },
  pro: { label: "Pro", pace: 0.99 },
  legend: { label: "Legend", pace: 1.1 },
};
const OPPONENT_COLORS = ["#a78bfa", "#34d399", "#f472b6", "#fbbf24", "#60a5fa"];
const GRID = [[0, 0], [2, 0], [3, 0], [0, -18], [2, -18]]; // [lane, dist] of the five opponents

export const placePoints = (place) => PLACE_POINTS[clamp(place, 1, PLACE_POINTS.length) - 1];
export const timeBonus = (time) => Math.max(0, Math.round((PAR_TIME - time) * 8));
export const finishScore = (place, time) => 200 + placePoints(place) + timeBonus(time);
export const progressScore = (dist) => Math.floor(clamp(dist / TRACK_LENGTH, 0, 1) * 200);
export const racePosition = (s) => 1 + s.opps.filter((o) => o.dist > s.dist).length;

export function createState(diff, random) {
  return {
    time: 0, countdown: COUNTDOWN, dist: 0, x: laneX(1), speed: 0, nitro: 100, crashes: 0, bump: 0,
    finalScore: null, place: null, finishCount: 0,
    opps: GRID.map(([lane, dist], i) => ({
      id: i, dist, lane, targetLane: lane, x: laneX(lane), speed: 0, laneCool: 1 + random() * 2,
      cruise: (64 + random() * 12) * diff.pace, color: OPPONENT_COLORS[i], finished: false,
    })),
  };
}

// Validates a save on top of a fresh grid; opponent identity (id, colour) is rebuilt, only race progress is restored.
export function restoreState(saved, diff, random) {
  const s = createState(diff, random);
  if (!isObj(saved)) return s;
  const minX = ROAD_X + CAR_W / 2 + 3, maxX = ROAD_X + ROAD_W - CAR_W / 2 - 3;
  overlay(s, saved, { time: [0, TIME_LIMIT * 2], countdown: [0, COUNTDOWN], dist: [0, TRACK_LENGTH], x: [minX, maxX], speed: [0, 150], nitro: [0, 100], crashes: [0, 1e6, true], bump: [0, 1], finishCount: [0, s.opps.length, true] });
  if (isNum(saved.finalScore)) s.finalScore = Math.max(0, Math.min(2000, Math.round(saved.finalScore)));
  if (Number.isInteger(saved.place)) s.place = Math.max(1, Math.min(s.opps.length + 1, saved.place));
  if (Array.isArray(saved.opps)) {
    s.opps.forEach((o, i) => {
      const p = saved.opps[i];
      if (!isObj(p)) return;
      overlay(o, p, { dist: [-50, TRACK_LENGTH + 500], lane: [0, LANES - 1, true], targetLane: [0, LANES - 1, true], x: [minX, maxX], speed: [0, 150], laneCool: [0, 10], cruise: [30, 120] });
      o.finished = p.finished === true;
    });
  }
  return s;
}

export function create({ settings = {}, saved, random = Math.random } = {}) {
  const v = VEHICLES[settings.vehicle] ?? VEHICLES.tuner;
  const diff = DIFFICULTY[settings.difficulty] ?? DIFFICULTY.pro;
  const s = restoreState(saved, diff, random);
  const particles = createParticles(160);
  const game = {
    level: 1,
    over: null,
    state: s,
    get score() { return s.finalScore ?? progressScore(s.dist); },
    hud: () => [
      { label: "Position", value: `${racePosition(s)}/${s.opps.length + 1}` },
      { label: "Speed", value: `${Math.round(s.speed * 3.6)} km/h` },
      { label: "Nitro", value: `${Math.round(s.nitro)}%` },
      { label: "Time", value: `${s.time.toFixed(1)}s` },
    ],
    snapshot: () => JSON.parse(JSON.stringify(s)),
    update(dt, input) {
      if (game.over) return;
      step(s, dt, input.down, v, random, game, particles);
      particles.update(dt);
    },
    render(ctx) { drawFrame(ctx, s, v, particles, game); },
  };
  return game;
}

// AI opponent: follow the lane, hold cruise speed (rubber-banded to the player) and avoid cars ahead.
export function driveOpponent(o, s, dt, random) {
  const gap = o.dist - s.dist;
  let target = o.cruise * (gap > 160 ? 0.93 : gap < -160 ? 1.07 : 1);
  o.laneCool -= dt;
  const others = [{ x: s.x, dist: s.dist, speed: s.speed }, ...s.opps.filter((p) => p !== o)];
  const blockedIn = (lane, ahead) => others.some((p) => Math.abs(p.x - laneX(lane)) < CAR_W * 0.95 && p.dist > o.dist - CAR_LEN * 0.5 && p.dist - o.dist < ahead);
  if (blockedIn(o.targetLane, CAR_LEN * 2.2)) {
    const ahead = others.filter((p) => Math.abs(p.x - o.x) < CAR_W * 0.95 && p.dist > o.dist).sort((a, b) => a.dist - b.dist)[0];
    if (ahead) target = Math.min(target, ahead.speed * 0.97);
    if (o.laneCool <= 0) {
      const options = [o.targetLane - 1, o.targetLane + 1].filter((l) => l >= 0 && l < LANES && !blockedIn(l, CAR_LEN * 3));
      if (options.length) { o.targetLane = options[Math.floor(random() * options.length)]; o.laneCool = 1.5; }
    }
  } else if (o.laneCool <= 0 && random() < 0.2 * dt) {
    const lane = clamp(o.targetLane + (random() < 0.5 ? -1 : 1), 0, LANES - 1);
    if (!blockedIn(lane, CAR_LEN * 3)) { o.targetLane = lane; o.laneCool = 2; }
  }
  o.speed += clamp(target - o.speed, -30 * dt, 28 * dt);
  const goal = laneX(o.targetLane);
  o.x += clamp(goal - o.x, -110 * dt, 110 * dt);
  o.dist += o.speed * dt;
}

// One simulation step (exported for tests).
export function step(s, dt, keys, v, random, game, particles) {
  if (s.countdown > 0) { s.countdown = Math.max(0, s.countdown - dt); return; }
  s.time += dt;
  s.bump = Math.max(0, s.bump - dt);
  const boosting = !!keys.boost && s.nitro > 0;
  const top = v.top + (boosting ? 20 : 0);
  if (keys.up || boosting) s.speed = Math.max(s.speed, Math.min(top, s.speed + v.accel * dt * (boosting ? 2.2 : 1)));
  else if (keys.down || keys.brake) s.speed -= v.accel * 2.4 * dt;
  else s.speed -= 5 * dt;
  if (s.speed > top) s.speed = Math.max(top, s.speed - 30 * dt);
  s.speed = Math.max(0, s.speed);
  s.nitro = clamp(s.nitro + (boosting ? -30 : 5) * dt, 0, 100);
  const dir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  const minX = ROAD_X + CAR_W / 2 + 3, maxX = ROAD_X + ROAD_W - CAR_W / 2 - 3;
  const wanted = s.x + dir * v.steer * dt * (0.4 + 0.6 * Math.min(1, s.speed / 30));
  s.x = clamp(wanted, minX, maxX);
  if (wanted !== s.x) s.speed = Math.max(0, s.speed - 18 * dt); // scraping the barrier
  s.dist += s.speed * dt;

  for (const o of s.opps) {
    driveOpponent(o, s, dt, random);
    if (!o.finished && o.dist >= TRACK_LENGTH) { o.finished = true; s.finishCount++; }
    if (Math.abs(s.x - o.x) < CAR_W * 0.92 && Math.abs(s.dist - o.dist) < CAR_LEN * 0.95) bumpCars(s, o, particles);
  }

  if (s.dist >= TRACK_LENGTH) {
    s.dist = TRACK_LENGTH;
    s.place = 1 + s.opps.filter((o) => o.finished).length;
    s.finalScore = finishScore(s.place, s.time);
    game.over = { completed: s.place <= 3, summary: `Finished ${ordinal(s.place)} of ${s.opps.length + 1} in ${s.time.toFixed(1)}s (${s.crashes} collisions).` };
    beep(s.place <= 3 ? 880 : 330, 0.3);
  } else if (s.time >= TIME_LIMIT) {
    game.over = { completed: false, summary: `Out of time in position ${racePosition(s)}.` };
  }
}

function bumpCars(s, o, particles) {
  if (s.dist <= o.dist) { s.dist = o.dist - CAR_LEN * 0.95; s.speed = Math.min(s.speed, o.speed * 0.95); }
  else { o.dist = s.dist - CAR_LEN * 0.95; o.speed = Math.min(o.speed, s.speed * 0.95); }
  const push = s.x >= o.x ? 1 : -1;
  s.x = clamp(s.x + push * 5, ROAD_X + CAR_W / 2 + 3, ROAD_X + ROAD_W - CAR_W / 2 - 3);
  if (s.bump <= 0) {
    s.bump = 0.6;
    s.crashes++;
    s.speed *= 0.85;
    particles?.burst(s.x, PLAYER_Y, 14, { speed: 140, life: 0.4, color: "#fde68a" });
    beep(130, 0.12, { type: "sawtooth" });
  }
}

const ordinal = (n) => `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : Math.min(n % 10, 4) % 4] ?? "th"}`;
const hash = (n) => { let h = Math.imul(n + 7, 2654435761) >>> 0; h ^= h >>> 13; return (Math.imul(h, 1274126177) >>> 0) / 4294967296; };

function drawFrame(ctx, s, v, particles, game) {
  const scroll = s.dist * PX;
  ctx.fillStyle = "#070b1a";
  ctx.fillRect(0, 0, W, H);
  // City blocks on both sides, scrolling with world position.
  for (let side = 0; side < 2; side++) {
    for (let i = Math.floor(scroll / 120) - 1; i < Math.floor(scroll / 120) + 6; i++) {
      const y = PLAYER_Y - (i * 120 - scroll) - 120;
      const hgt = 60 + hash(i * 2 + side) * 70;
      const bx = side === 0 ? ROAD_X - 20 - hgt : ROAD_X + ROAD_W + 20;
      ctx.fillStyle = "#111a33";
      ctx.fillRect(bx, y, hgt, 100);
      ctx.fillStyle = "#fde68a";
      for (let w = 0; w < 4; w++) if (hash(i * 31 + w * 7 + side) > 0.45) ctx.fillRect(bx + 8 + (w % 2) * (hgt / 2 - 6), y + 10 + Math.floor(w / 2) * 40, 8, 12);
      ctx.fillStyle = "rgba(251,191,36,0.9)";
      ctx.fillRect(side === 0 ? ROAD_X - 14 : ROAD_X + ROAD_W + 8, y + 50, 6, 6);
    }
  }
  ctx.fillStyle = "#1c2030";
  ctx.fillRect(ROAD_X, 0, ROAD_W, H);
  ctx.fillStyle = "#e2e8f0";
  ctx.fillRect(ROAD_X - 4, 0, 4, H);
  ctx.fillRect(ROAD_X + ROAD_W, 0, 4, H);
  ctx.fillStyle = "#64748b";
  const dashOffset = scroll % 80;
  for (let i = 1; i < LANES; i++) for (let y = -80 + dashOffset; y < H; y += 80) ctx.fillRect(ROAD_X + LANE_W * i - 2, y, 4, 40);
  // Start and finish lines.
  for (const line of [0, TRACK_LENGTH]) {
    const y = PLAYER_Y - (line - s.dist) * PX;
    if (y > -20 && y < H + 20) for (let k = 0; k < 20; k++) { ctx.fillStyle = k % 2 ? "#f8fafc" : "#0f172a"; ctx.fillRect(ROAD_X + k * (ROAD_W / 20), y, ROAD_W / 20, 10); }
  }
  for (const o of s.opps) {
    const y = PLAYER_Y - (o.dist - s.dist) * PX;
    if (y > -CAR_H && y < H + CAR_H) drawCar(ctx, o.x, y, o.color, false);
  }
  drawCar(ctx, s.x, PLAYER_Y, v.color, s.nitro < 100 && s.speed > v.top + 1);
  particles.draw(ctx);
  // Race progress strip.
  ctx.fillStyle = "#1e293b";
  ctx.fillRect(40, 60, 6, 360);
  for (const o of s.opps) { ctx.fillStyle = o.color; ctx.fillRect(36, 420 - clamp(o.dist / TRACK_LENGTH, 0, 1) * 360, 14, 5); }
  ctx.fillStyle = "#fff";
  ctx.fillRect(34, 420 - clamp(s.dist / TRACK_LENGTH, 0, 1) * 360, 18, 7);
  text(ctx, `P${racePosition(s)}`, 650, 40, { size: 28, color: "#fbbf24" });
  if (s.nitro < 100) {
    ctx.fillStyle = "#0ea5e9";
    ctx.fillRect(650, H - 24, s.nitro * 1.2, 8);
    text(ctx, "NITRO", 650, H - 30, { size: 11, color: "#7dd3fc" });
  }
  if (s.countdown > 0) text(ctx, String(Math.ceil(s.countdown)), W / 2, 200, { size: 96, color: "#f8fafc", align: "center", weight: "800" });
  else if (s.time < 0.8) text(ctx, "GO!", W / 2, 200, { size: 96, color: "#4ade80", align: "center", weight: "800" });
  if (game.over) text(ctx, s.place ? `FINISHED ${ordinal(s.place)}` : "TIME UP", W / 2, 200, { size: 48, color: "#fbbf24", align: "center", weight: "800" });
}

function drawCar(ctx, cx, y, color, flame) {
  if (flame) { ctx.fillStyle = "#38bdf8"; ctx.fillRect(cx - 8, y + CAR_H, 16, 14); }
  ctx.fillStyle = color;
  roundRect(ctx, cx - CAR_W / 2, y, CAR_W, CAR_H, 8);
  ctx.fill();
  ctx.fillStyle = "#0f172a";
  roundRect(ctx, cx - CAR_W / 2 + 5, y + 14, CAR_W - 10, 16, 4);
  ctx.fill();
  ctx.fillStyle = "#fef08a";
  ctx.fillRect(cx - CAR_W / 2 + 3, y + 1, 6, 4);
  ctx.fillRect(cx + CAR_W / 2 - 9, y + 1, 6, 4);
}

export default { width: W, height: H, create };
