import { clamp, polygonsOverlap, rectCorners, text, wrapAngle } from "../../platform/draw.js";
import { beep } from "../../platform/sound.js";
import { isNum, isObj, overlay, pickKey } from "./restore.js";

// Car Parking Simulator: low-speed bicycle-model car (steering angle, reverse, handbrake), five levels.
// Park fully inside the bay, aligned and nearly stopped, before time runs out. Collisions cost points.
export const W = 800;
export const H = 480;
export const HOLD_TIME = 0.8;
export const MAX_SPEED_PARKED = 6;
export const ALL_CLEAR_BONUS = 300;

export const VEHICLES = {
  compact: { label: "Compact", len: 54, wid: 26, wheelbase: 32, maxSteer: 0.65, accel: 130, top: 115, color: "#22d3ee" },
  sedan: { label: "Sedan", len: 64, wid: 28, wheelbase: 40, maxSteer: 0.58, accel: 115, top: 115, color: "#f59e0b" },
  van: { label: "Delivery van", len: 78, wid: 32, wheelbase: 50, maxSteer: 0.5, accel: 95, top: 100, color: "#e2e8f0" },
};
export const DIFFICULTY = {
  easy: { label: "Easy", timeScale: 1.4, maxHits: 8, angleTol: 0.22 },
  normal: { label: "Normal", timeScale: 1, maxHits: 5, angleTol: 0.2 },
  hard: { label: "Hard", timeScale: 0.75, maxHits: 3, angleTol: 0.15 },
};
export const LEVEL_COUNT = 5;
const LEVEL_TIME = [60, 60, 70, 70, 80];
const BAY_LEN_MARGIN = [34, 28, 26, 22, 18];
const BAY_WID_MARGIN = [30, 22, 20, 16, 14];
const HIT_PENALTY = 40;
const PARKED_COLORS = ["#a78bfa", "#fb7185", "#4ade80", "#60a5fa", "#fbbf24"];

const wall = (cx, cy, w, h) => ({ cx, cy, w, h, kind: "wall" });
const cone = (cx, cy) => ({ cx, cy, w: 14, h: 14, kind: "cone" });
const parkedCar = (cx, cy, vertical, i = 0) => ({ cx, cy, w: vertical ? 28 : 64, h: vertical ? 64 : 28, kind: "car", color: PARKED_COLORS[i % PARKED_COLORS.length] });
const BOUNDS = [wall(W / 2, -10, W + 40, 20), wall(W / 2, H + 10, W + 40, 20), wall(-10, H / 2, 20, H + 40), wall(W + 10, H / 2, 20, H + 40)];

// Level layout for a given vehicle (bay size scales with the car and shrinks with the level).
export function levelDef(index, v) {
  const i = clamp(index, 0, LEVEL_COUNT - 1);
  const len = v.len + BAY_LEN_MARGIN[i], wid = v.wid + BAY_WID_MARGIN[i];
  const time = LEVEL_TIME[i];
  const side = wid / 2 + 14 + 4; // centre offset of a parked neighbour (vertical bay)
  let bay, start, obstacles;
  if (i === 0) {
    bay = { cx: 600, cy: 130, len, wid, angle: -Math.PI / 2 };
    start = { x: 140, y: 400, angle: 0 };
    obstacles = [cone(430, 300), cone(520, 380), cone(330, 200), parkedCar(700, 300, true, 0)];
  } else if (i === 1) {
    bay = { cx: 400, cy: 110, len, wid, angle: -Math.PI / 2 };
    start = { x: 150, y: 400, angle: 0 };
    obstacles = [parkedCar(400 - side, 110, true, 0), parkedCar(400 + side, 110, true, 1), parkedCar(230, 110, true, 2), parkedCar(570, 110, true, 3), parkedCar(660, 110, true, 4), cone(500, 300)];
  } else if (i === 2) {
    const cy = 60 + wid / 2 + 4;
    bay = { cx: 340, cy, len, wid, angle: 0 };
    const off = len / 2 + 32 + 4;
    start = { x: 650, y: 300, angle: Math.PI };
    obstacles = [wall(400, 40, 800, 40), parkedCar(340 - off, cy, false, 0), parkedCar(340 + off, cy, false, 1), parkedCar(560, cy, false, 2), cone(450, 230), cone(240, 230), parkedCar(200, 400, false, 3)];
  } else if (i === 3) {
    bay = { cx: 620, cy: 130, len, wid, angle: -Math.PI / 2 };
    start = { x: 110, y: 400, angle: 0 };
    const wx = wid / 2 + 10, top = 130 - len / 2 - 10;
    obstacles = [wall(620 - wx, top + 80, 12, 180), wall(620 + wx, top + 80, 12, 180), wall(620, top, wid + 32, 12), wall(400, 250, 24, 24), parkedCar(300, 420, false, 1), parkedCar(480, 420, false, 2), cone(250, 250)];
  } else {
    bay = { cx: 170, cy: 110, len, wid, angle: -Math.PI / 2 };
    start = { x: 700, y: 420, angle: Math.PI };
    obstacles = [parkedCar(170 - side, 110, true, 0), parkedCar(170 + side, 110, true, 1), parkedCar(330, 110, true, 2), wall(450, 280, 24, 24), parkedCar(250, 300, false, 3), parkedCar(560, 300, false, 4), cone(350, 400), cone(620, 200)];
  }
  return { index: i, name: ["Open lot", "Between two cars", "Parallel parking", "Garage bay", "Tight squeeze"][i], time, bay, start, obstacles: [...BOUNDS, ...obstacles] };
}

export const carPolygon = (c, v) => rectCorners(c.x, c.y, v.len, v.wid, c.angle);
export const obstaclePolygon = (o) => rectCorners(o.cx, o.cy, o.w, o.h, o.angle ?? 0);
export const hitsObstacle = (c, v, obstacles) => {
  const poly = carPolygon(c, v);
  return obstacles.some((o) => polygonsOverlap(poly, obstaclePolygon(o)));
};

// Angular error (radians) between the car and the bay axis, ignoring direction (0..pi/2).
export function alignmentError(angle, bayAngle) {
  const d = Math.abs(wrapAngle(angle - bayAngle));
  return Math.min(d, Math.PI - d);
}

// Car fully inside the bay (all corners, 3 px tolerance) and aligned.
export function isParked(c, v, bay, angleTol) {
  if (alignmentError(c.angle, bay.angle) > angleTol) return false;
  const ca = Math.cos(bay.angle), sa = Math.sin(bay.angle);
  return carPolygon(c, v).every((p) => {
    const dx = p.x - bay.cx, dy = p.y - bay.cy;
    return Math.abs(dx * ca + dy * sa) <= bay.len / 2 + 3 && Math.abs(-dx * sa + dy * ca) <= bay.wid / 2 + 3;
  });
}

// Smallest distance from the car outline (8 sample points) to any obstacle box; used by parking sensors.
export function clearance(c, v, obstacles) {
  const pts = carPolygon(c, v);
  const all = [...pts, ...pts.map((p, k) => ({ x: (p.x + pts[(k + 1) % 4].x) / 2, y: (p.y + pts[(k + 1) % 4].y) / 2 }))];
  let best = Infinity;
  for (const o of obstacles) {
    for (const p of all) {
      const dx = Math.max(Math.abs(p.x - o.cx) - o.w / 2, 0), dy = Math.max(Math.abs(p.y - o.cy) - o.h / 2, 0);
      best = Math.min(best, Math.hypot(dx, dy));
    }
  }
  return best;
}

export const levelScore = (timeLeft, alignErr, angleTol, hits) =>
  Math.max(0, 400 + Math.round(Math.min(timeLeft, 60) * 4) + Math.round(100 * (1 - clamp(alignErr / angleTol, 0, 1))) - HIT_PENALTY * hits);

function startLevel(s, index, v, diff) {
  const def = levelDef(index, v);
  s.levelIndex = def.index;
  s.car = { x: def.start.x, y: def.start.y, angle: def.start.angle, speed: 0, steer: 0 };
  s.timeLeft = def.time * diff.timeScale;
  s.hits = 0;
  s.hold = 0;
  s.hitCool = 0;
  s.banner = 0;
  return def;
}

export function createState(v, diff) {
  const s = { score: 0, totalHits: 0, cleared: 0, bannerText: "", levelScores: [] };
  startLevel(s, 0, v, diff);
  return s;
}

// Validates a save on top of a fresh state. The vehicle and difficulty keys travel with the save so a resumed run
// is rebuilt with the settings it was played with, not whatever the settings are now.
export function restoreState(saved, vehicleKey, difficultyKey) {
  const s = createState(VEHICLES[vehicleKey], DIFFICULTY[difficultyKey]);
  s.vehicle = vehicleKey;
  s.difficulty = difficultyKey;
  if (!isObj(saved)) return s;
  if (isNum(saved.levelIndex)) startLevel(s, clamp(Math.round(saved.levelIndex), 0, LEVEL_COUNT - 1), VEHICLES[vehicleKey], DIFFICULTY[difficultyKey]);
  overlay(s, saved, {
    score: [0, 1e6, true], totalHits: [0, 1e4, true], cleared: [0, LEVEL_COUNT, true], timeLeft: [0, 300],
    hits: [0, 100, true], hold: [0, HOLD_TIME], hitCool: [0, 1], banner: [0, 2],
  });
  if (isObj(saved.car)) overlay(s.car, saved.car, { x: [0, W], y: [0, H], angle: [-Math.PI, Math.PI], speed: [-150, 150], steer: [-1, 1] });
  if (typeof saved.bannerText === "string") s.bannerText = saved.bannerText.slice(0, 60);
  if (Array.isArray(saved.levelScores)) s.levelScores = saved.levelScores.filter(isNum).slice(0, LEVEL_COUNT).map((n) => Math.max(0, Math.min(1e5, n)));
  return s;
}

export function create({ settings = {}, saved } = {}) {
  const live = isObj(saved) ? saved : {};
  const vehicleKey = pickKey(VEHICLES, live.vehicle, pickKey(VEHICLES, settings.vehicle, "compact"));
  const difficultyKey = pickKey(DIFFICULTY, live.difficulty, pickKey(DIFFICULTY, settings.difficulty, "normal"));
  const v = VEHICLES[vehicleKey];
  const diff = DIFFICULTY[difficultyKey];
  const sensors = settings.sensors !== false;
  const s = restoreState(saved, vehicleKey, difficultyKey);
  const game = {
    over: null,
    state: s,
    get level() { return s.levelIndex + 1; },
    get score() { return s.score; },
    hud: () => [
      { label: "Time", value: `${Math.ceil(s.timeLeft)}s` },
      { label: "Hits", value: `${s.hits}/${diff.maxHits}` },
      { label: "Gear", value: s.car.speed < -1 ? "R" : s.car.speed > 1 ? "D" : "P" },
      { label: "Speed", value: `${Math.round(Math.abs(s.car.speed) * 0.25)} km/h` },
    ],
    snapshot: () => JSON.parse(JSON.stringify(s)),
    update(dt, input) {
      if (game.over) return;
      step(s, dt, input.down, v, diff, game, sensors);
    },
    render(ctx) { drawFrame(ctx, s, v, diff, sensors, game); },
  };
  return game;
}

// One simulation step (exported for tests).
export function step(s, dt, keys, v, diff, game, sensors = false) {
  if (s.banner > 0) {
    s.banner -= dt;
    if (s.banner <= 0) startLevel(s, s.levelIndex + 1, v, diff);
    return;
  }
  const def = levelDef(s.levelIndex, v);
  const c = s.car;
  s.timeLeft = Math.max(0, s.timeLeft - dt);
  s.hitCool = Math.max(0, s.hitCool - dt);

  const dir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  const target = dir * v.maxSteer;
  const rate = dir ? 2.2 : 2.8;
  c.steer += clamp(target - c.steer, -rate * dt, rate * dt);

  const brakeDecel = v.accel * 2.2;
  if (keys.up && !keys.down) c.speed += (c.speed < 0 ? brakeDecel : v.accel) * dt;
  else if (keys.down && !keys.up) c.speed -= (c.speed > 0 ? brakeDecel : v.accel * 0.8) * dt;
  else c.speed -= clamp(c.speed, -45 * dt, 45 * dt);
  if (keys.brake || keys.action) c.speed -= clamp(c.speed, -320 * dt, 320 * dt);
  c.speed = clamp(c.speed, -v.top * 0.55, v.top);

  const prev = { x: c.x, y: c.y, angle: c.angle };
  c.angle = wrapAngle(c.angle + (c.speed / v.wheelbase) * Math.tan(c.steer) * dt);
  c.x += Math.cos(c.angle) * c.speed * dt;
  c.y += Math.sin(c.angle) * c.speed * dt;

  if (hitsObstacle(c, v, def.obstacles)) {
    c.x = prev.x; c.y = prev.y; c.angle = prev.angle;
    c.speed = -c.speed * 0.2;
    if (s.hitCool <= 0) {
      s.hitCool = 0.5;
      s.hits++;
      s.totalHits++;
      beep(120, 0.15, { type: "sawtooth" });
    }
  } else if (sensors && clearance(c, v, def.obstacles) < 14 && Math.abs(c.speed) > 2 && Math.floor(s.timeLeft * 6) % 2 === 0) {
    beep(900, 0.03, { volume: 0.02 });
  }

  const parked = isParked(c, v, def.bay, diff.angleTol) && Math.abs(c.speed) < MAX_SPEED_PARKED;
  s.hold = parked ? s.hold + dt : 0;
  if (s.hold >= HOLD_TIME) {
    const gained = levelScore(s.timeLeft, alignmentError(c.angle, def.bay.angle), diff.angleTol, s.hits);
    s.score += gained;
    s.cleared++;
    s.levelScores.push(gained);
    s.hold = 0;
    c.speed = 0;
    beep(784, 0.2);
    if (s.cleared >= LEVEL_COUNT) {
      s.score += ALL_CLEAR_BONUS;
      s.bannerText = "";
      game.over = { completed: true, summary: `All ${LEVEL_COUNT} levels parked with ${s.totalHits} collisions.` };
    } else {
      s.banner = 1.6;
      s.bannerText = `Level ${s.levelIndex + 1} parked  +${gained}`;
    }
    return;
  }
  if (s.hits >= diff.maxHits) game.over = { completed: false, summary: `Too many collisions on level ${s.levelIndex + 1} (${s.cleared} parked).` };
  else if (s.timeLeft <= 0) game.over = { completed: false, summary: `Time ran out on level ${s.levelIndex + 1} (${s.cleared} parked).` };
}

function drawBox(ctx, o) {
  ctx.fillStyle = o.kind === "wall" ? "#475569" : o.kind === "cone" ? "#f97316" : o.color;
  ctx.fillRect(o.cx - o.w / 2, o.cy - o.h / 2, o.w, o.h);
  if (o.kind === "car") {
    ctx.fillStyle = "rgba(15,23,42,0.7)";
    if (o.w > o.h) ctx.fillRect(o.cx - o.w / 4, o.cy - o.h / 2 + 4, o.w / 2, o.h - 8);
    else ctx.fillRect(o.cx - o.w / 2 + 4, o.cy - o.h / 4, o.w - 8, o.h / 2);
  }
}

function drawFrame(ctx, s, v, diff, sensors, game) {
  const def = levelDef(s.levelIndex, v);
  ctx.fillStyle = "#2b3038";
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(def.bay.cx, def.bay.cy);
  ctx.rotate(def.bay.angle);
  const ok = isParked(s.car, v, def.bay, diff.angleTol);
  ctx.fillStyle = ok ? "rgba(74,222,128,0.28)" : "rgba(250,250,250,0.08)";
  ctx.fillRect(-def.bay.len / 2, -def.bay.wid / 2, def.bay.len, def.bay.wid);
  ctx.strokeStyle = ok ? "#4ade80" : "#f8fafc";
  ctx.lineWidth = 3;
  ctx.strokeRect(-def.bay.len / 2, -def.bay.wid / 2, def.bay.len, def.bay.wid);
  ctx.restore();
  for (const o of def.obstacles) drawBox(ctx, o);
  const c = s.car;
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.rotate(c.angle);
  ctx.fillStyle = v.color;
  ctx.fillRect(-v.len / 2, -v.wid / 2, v.len, v.wid);
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(-v.len * 0.1, -v.wid / 2 + 3, v.len * 0.35, v.wid - 6);
  ctx.fillStyle = "#fef08a";
  ctx.fillRect(v.len / 2 - 3, -v.wid / 2 + 2, 3, 5);
  ctx.fillRect(v.len / 2 - 3, v.wid / 2 - 7, 3, 5);
  if (c.speed < -1) { ctx.fillStyle = "#f8fafc"; ctx.fillRect(-v.len / 2, -v.wid / 2 + 3, 3, 5); ctx.fillRect(-v.len / 2, v.wid / 2 - 8, 3, 5); }
  ctx.fillStyle = "#020617";
  for (const sx of [v.wheelbase / 2, -v.wheelbase / 2]) for (const sy of [-v.wid / 2, v.wid / 2]) {
    ctx.save();
    ctx.translate(sx, sy);
    if (sx > 0) ctx.rotate(c.steer);
    ctx.fillRect(-5, -2, 10, 4);
    ctx.restore();
  }
  ctx.restore();
  if (sensors) {
    const d = clearance(c, v, def.obstacles);
    if (d < 40) text(ctx, `${Math.round(d)} px`, c.x, c.y - v.len / 2 - 8, { size: 12, color: d < 14 ? "#f87171" : "#fbbf24", align: "center" });
  }
  if (s.hold > 0) {
    ctx.fillStyle = "#4ade80";
    ctx.fillRect(W / 2 - 60, H - 20, 120 * clamp(s.hold / HOLD_TIME, 0, 1), 8);
    text(ctx, "HOLD STILL", W / 2, H - 26, { size: 12, color: "#86efac", align: "center" });
  }
  text(ctx, `Level ${def.index + 1}: ${def.name}`, 16, 28, { size: 16, color: "#e2e8f0" });
  if (s.banner > 0) text(ctx, s.bannerText, W / 2, H / 2, { size: 40, color: "#4ade80", align: "center", weight: "800" });
  if (game.over) text(ctx, game.over.completed ? "ALL PARKED!" : "FAILED", W / 2, H / 2, { size: 48, color: "#fbbf24", align: "center", weight: "800" });
}

export default { width: W, height: H, create };
