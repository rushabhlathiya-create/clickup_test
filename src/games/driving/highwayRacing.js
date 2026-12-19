import { clamp, createParticles, rectsOverlap, roundRect, text } from "../../platform/draw.js";
import { beep } from "../../platform/sound.js";
import { isNum, isObj, overlay, safeColor } from "./restore.js";

// Highway Racing: five-lane highway, overtake traffic for near-miss bonuses, nitro on a limited tank.
export const W = 800;
export const H = 480;
export const LANES = 5;
const ROAD_X = 140, ROAD_W = 520, LANE_W = ROAD_W / LANES;
const CAR_W = 34, CAR_H = 62;
export const laneX = (lane) => ROAD_X + LANE_W * (lane + 0.5);

export const VEHICLES = {
  sports: { label: "Sports car", top: 70, accel: 26, steer: 330, color: "#ef4444" },
  muscle: { label: "Muscle car", top: 78, accel: 20, steer: 270, color: "#f59e0b" },
  hatchback: { label: "Hatchback", top: 58, accel: 30, steer: 390, color: "#22d3ee" },
};
const DENSITY = { light: 1.6, normal: 1.1, heavy: 0.75 }; // seconds between spawns

const normScroll = (n) => ((n % 80) + 80) % 80;
const createState = () => ({ x: laneX(2), speed: 30, distance: 0, bonus: 0, nitro: 100, traffic: [], spawnIn: 1, scroll: 0, nearMisses: 0, time: 0 });

// Validates a save on top of fresh defaults: finite clamped numbers, a sanitised traffic array, normalised scroll.
export function restoreState(saved) {
  const s = createState();
  if (!isObj(saved)) return s;
  overlay(s, saved, {
    x: [ROAD_X + CAR_W / 2 + 4, ROAD_X + ROAD_W - CAR_W / 2 - 4], speed: [15, 200], distance: [0, 1e9], bonus: [0, 1e7, true], nitro: [0, 100],
    spawnIn: [0, 10], nearMisses: [0, 1e6, true], time: [0, 1e7],
  });
  if (isNum(saved.scroll)) s.scroll = normScroll(saved.scroll);
  if (Array.isArray(saved.traffic)) {
    s.traffic = saved.traffic.slice(0, 40).filter(isObj).map((t) => ({
      lane: isNum(t.lane) ? Math.max(0, Math.min(LANES - 1, Math.round(t.lane))) : 0,
      y: isNum(t.y) ? clamp(t.y, -CAR_H * 3, H + CAR_H) : -CAR_H,
      speed: isNum(t.speed) ? clamp(t.speed, 0, 60) : 20,
      scored: t.scored === true,
      color: safeColor(t.color, "#94a3b8"),
    }));
  }
  return s;
}

export function create({ settings = {}, saved, random = Math.random } = {}) {
  const v = VEHICLES[settings.vehicle] ?? VEHICLES.sports;
  const gap = DENSITY[settings.traffic] ?? DENSITY.normal;
  const s = restoreState(saved);
  const particles = createParticles(120);
  const game = {
    level: 1,
    over: null,
    get score() { return Math.floor(s.distance / 8) + s.bonus; },
    state: s,
    hud: () => [
      { label: "Speed", value: `${Math.round(s.speed * 3.6)} km/h` },
      { label: "Nitro", value: `${Math.round(s.nitro)}%` },
      { label: "Near misses", value: s.nearMisses },
    ],
    snapshot: () => JSON.parse(JSON.stringify(s)),
    update(dt, input) {
      if (game.over) return;
      step(s, dt, input.down, v, gap, random, game, particles);
      particles.update(dt);
    },
    render(ctx) { drawFrame(ctx, s, v, particles, game); },
  };
  return game;
}

// One simulation step (exported for tests).
export function step(s, dt, keys, v, gap, random, game, particles) {
  s.time += dt;
  const boosting = keys.boost && s.nitro > 0;
  const topSpeed = v.top + (boosting ? 22 : 0) + Math.min(s.time * 0.2, 12);
  if (keys.up || boosting) s.speed += v.accel * dt * (boosting ? 2 : 1);
  else if (keys.down) s.speed -= v.accel * 2.2 * dt;
  else s.speed -= 4 * dt;
  s.speed = clamp(s.speed, 15, topSpeed);
  s.nitro = clamp(s.nitro + (boosting ? -28 : 6) * dt, 0, 100);
  const dir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  s.x = clamp(s.x + dir * v.steer * dt, ROAD_X + CAR_W / 2 + 4, ROAD_X + ROAD_W - CAR_W / 2 - 4);
  s.distance += s.speed * dt;
  s.scroll = (s.scroll + s.speed * 6 * dt) % 80;
  game.level = 1 + Math.floor(s.distance / 2500);

  s.spawnIn -= dt;
  if (s.spawnIn <= 0) {
    s.spawnIn = (gap / (1 + game.level * 0.12)) * (0.6 + random() * 0.8);
    s.traffic.push({ lane: Math.floor(random() * LANES), y: -CAR_H, speed: 14 + random() * 14, scored: false, color: `hsl(${Math.floor(random() * 360)} 55% 55%)` });
  }
  const me = { x: s.x - CAR_W / 2, y: H - 110, w: CAR_W, h: CAR_H };
  for (const t of s.traffic) {
    t.y += (s.speed - t.speed) * 6 * dt;
    const box = { x: laneX(t.lane) - CAR_W / 2, y: t.y, w: CAR_W, h: CAR_H };
    if (rectsOverlap(me, box)) {
      game.over = { completed: false, summary: `Crashed after ${(s.distance / 1000).toFixed(1)} km with ${s.nearMisses} near misses.` };
      particles?.burst(s.x, me.y, 40, { speed: 220, life: 0.9, color: "#fb923c" });
      beep(90, 0.3, { type: "sawtooth" });
      return;
    }
    // Near miss: overtaking a car in an adjacent lane at close range.
    if (!t.scored && t.y > me.y + CAR_H && Math.abs(box.x - me.x) <= LANE_W * 1.1) {
      t.scored = true;
      s.nearMisses++;
      s.bonus += 25;
    }
  }
  s.traffic = s.traffic.filter((t) => t.y < H + CAR_H && t.y > -CAR_H * 3);
}

function drawFrame(ctx, s, v, particles, game) {
  ctx.fillStyle = "#1f3b2d";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#2b2f3a";
  ctx.fillRect(ROAD_X, 0, ROAD_W, H);
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(ROAD_X - 4, 0, 4, H);
  ctx.fillRect(ROAD_X + ROAD_W, 0, 4, H);
  ctx.fillStyle = "#cbd5e1";
  for (let i = 1; i < LANES; i++) {
    for (let y = -80 + normScroll(s.scroll); y < H; y += 80) ctx.fillRect(ROAD_X + LANE_W * i - 2, y, 4, 44);
  }
  for (const t of s.traffic) drawCar(ctx, laneX(t.lane), t.y, t.color);
  drawCar(ctx, s.x, H - 110, v.color, game.over ? "#000" : null);
  particles.draw(ctx);
  if (s.nitro < 100) {
    ctx.fillStyle = "#0ea5e9";
    ctx.fillRect(20, H - 24, s.nitro * 1.2, 8);
    text(ctx, "NITRO", 20, H - 30, { size: 11, color: "#7dd3fc" });
  }
}

function drawCar(ctx, cx, y, color, tint) {
  ctx.fillStyle = color;
  roundRect(ctx, cx - CAR_W / 2, y, CAR_W, CAR_H, 8);
  ctx.fill();
  ctx.fillStyle = tint ?? "#0f172a";
  roundRect(ctx, cx - CAR_W / 2 + 5, y + 12, CAR_W - 10, 16, 4);
  ctx.fill();
}

export default { width: W, height: H, create };
