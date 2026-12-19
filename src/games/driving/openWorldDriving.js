import { clamp, text, wrapAngle } from "../../platform/draw.js";
import { beep } from "../../platform/sound.js";
import { createRandom } from "../../platform/random.js";
import { isNum, isObj, overlay, safeColor } from "./restore.js";

// Open World Driving: a large procedural city (road grid + buildings from a seed). Drive freely, hit
// checkpoints (rally) or pick up and drop off parcels (delivery) before the clock runs out, avoid traffic.
export const W = 800;
export const H = 480;
export const BLOCK = 360; // distance between road centre lines
export const ROAD = 90; // road width
export const GRID = 8; // blocks per side
export const WORLD = BLOCK * GRID;
export const CAR_R = 13;
export const OBJECTIVE_R = 42;
export const COMPLETION_BONUS = 300;

export const VEHICLES = {
  coupe: { label: "Coupe", top: 300, accel: 220, steer: 2.6, grip: 7, color: "#ef4444" },
  van: { label: "Delivery van", top: 255, accel: 180, steer: 2.1, grip: 6, color: "#e2e8f0" },
  truck: { label: "Pickup truck", top: 230, accel: 150, steer: 1.9, grip: 5.5, color: "#f59e0b" },
};
export const DIFFICULTY = {
  easy: { label: "Easy", startTime: 100, target: 8 },
  normal: { label: "Normal", startTime: 80, target: 10 },
  hard: { label: "Hard", startTime: 62, target: 12 },
};
export const WEATHER = {
  clear: { label: "Clear", grip: 1 },
  rain: { label: "Rain", grip: 0.55 },
  night: { label: "Night", grip: 0.9 },
};
export const TRAFFIC = { light: 14, normal: 24, heavy: 36 };
const BUILDING_COLORS = ["#475569", "#57534e", "#64748b", "#4b5563", "#6b7280"];

export function buildConfig(settings = {}) {
  const diff = DIFFICULTY[settings.difficulty] ?? DIFFICULTY.normal;
  const mode = settings.mode === "delivery" ? "delivery" : "rally";
  return {
    vehicle: VEHICLES[settings.vehicle] ?? VEHICLES.coupe,
    weatherKey: WEATHER[settings.weather] ? settings.weather : "clear",
    weather: WEATHER[settings.weather] ?? WEATHER.clear,
    mode,
    startTime: diff.startTime,
    target: mode === "delivery" ? Math.ceil(diff.target / 2) : diff.target,
    trafficCount: TRAFFIC[settings.traffic] ?? TRAFFIC.normal,
  };
}

// World: blocks[i][j] = { kind: 'building' | 'park' | 'plaza', rects: [{x,y,w,h,color}] } (AABBs in world px).
export function generateWorld(seed) {
  const rnd = createRandom(seed);
  const blocks = [];
  const pad = ROAD / 2 + 10, size = BLOCK - ROAD - 20;
  for (let i = 0; i < GRID; i++) {
    blocks.push([]);
    for (let j = 0; j < GRID; j++) {
      const x0 = i * BLOCK + pad, y0 = j * BLOCK + pad;
      const roll = rnd();
      const rects = [];
      let kind = "building";
      if (roll < 0.2) {
        kind = "park";
        for (let k = 0, n = 3 + rnd.int(0, 3); k < n; k++) rects.push({ x: x0 + rnd.range(10, size - 30), y: y0 + rnd.range(10, size - 30), w: 20, h: 20, color: "#166534" });
      } else if (roll < 0.28) kind = "plaza";
      else if (roll < 0.55) rects.push({ x: x0 + 10, y: y0 + 10, w: size - 20, h: size - 20, color: rnd.pick(BUILDING_COLORS) });
      else {
        const half = size / 2 - 6;
        for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) if (rnd() < 0.8) rects.push({ x: x0 + ox * (half + 12) + 2, y: y0 + oy * (half + 12) + 2, w: half - 4 + rnd.range(0, 8), h: half - 4 + rnd.range(0, 8), color: rnd.pick(BUILDING_COLORS) });
      }
      blocks[i].push({ kind, rects });
    }
  }
  return { seed, blocks };
}

export const nodePos = (i, j) => ({ x: i * BLOCK, y: j * BLOCK });
export function onRoad(x, y) {
  const mx = ((x % BLOCK) + BLOCK) % BLOCK, my = ((y % BLOCK) + BLOCK) % BLOCK;
  return Math.min(mx, BLOCK - mx) < ROAD / 2 || Math.min(my, BLOCK - my) < ROAD / 2;
}
const blockIndex = (v) => clamp(Math.floor(v / BLOCK), 0, GRID - 1);

// Rects of the blocks around a point (collision candidates).
export function nearbyRects(world, x, y) {
  const bi = blockIndex(x), bj = blockIndex(y), out = [];
  for (let i = Math.max(0, bi - 1); i <= Math.min(GRID - 1, bi + 1); i++) for (let j = Math.max(0, bj - 1); j <= Math.min(GRID - 1, bj + 1); j++) out.push(...world.blocks[i][j].rects);
  return out;
}

// Push a circle out of any rect it overlaps; returns the summed push normal (or null).
export function resolveCircle(c, r, rects) {
  let hit = null;
  for (const b of rects) {
    const px = clamp(c.x, b.x, b.x + b.w), py = clamp(c.y, b.y, b.y + b.h);
    const dx = c.x - px, dy = c.y - py, d = Math.hypot(dx, dy);
    if (d >= r) continue;
    let nx, ny;
    if (d > 0) { nx = dx / d; ny = dy / d; c.x = px + nx * r; c.y = py + ny * r; }
    else {
      // Centre is inside the rect: leave through the nearest side.
      const gaps = [[c.x - b.x, -1, 0], [b.x + b.w - c.x, 1, 0], [c.y - b.y, 0, -1], [b.y + b.h - c.y, 0, 1]].sort((p, q) => p[0] - q[0])[0];
      [, nx, ny] = gaps;
      c.x += nx * (gaps[0] + r); c.y += ny * (gaps[0] + r);
    }
    hit = { nx, ny };
  }
  return hit;
}

// Traffic cars travel node to node along the grid in the right-hand lane.
export function trafficPos(t) {
  const a = nodePos(t.i, t.j), b = nodePos(t.ni, t.nj);
  const dx = Math.sign(b.x - a.x), dy = Math.sign(b.y - a.y);
  const lane = ROAD * 0.22;
  return { x: a.x + (b.x - a.x) * t.t - dy * lane, y: a.y + (b.y - a.y) * t.t + dx * lane, dx, dy };
}
export function pickNext(t, random) {
  const options = [[1, 0], [-1, 0], [0, 1], [0, -1]]
    .map(([di, dj]) => [t.ni + di, t.nj + dj])
    .filter(([i, j]) => i >= 0 && j >= 0 && i <= GRID && j <= GRID && !(i === t.i && j === t.j));
  const [ni, nj] = options[Math.floor(random() * options.length)] ?? [t.i, t.j];
  t.i = t.ni; t.j = t.nj; t.ni = ni; t.nj = nj; t.t = 0;
}
function spawnTraffic(count, avoid, random) {
  const cars = [];
  while (cars.length < count) {
    const i = Math.floor(random() * GRID), j = Math.floor(random() * (GRID + 1));
    const horizontal = random() < 0.5;
    const t = { i, j, ni: horizontal ? (random() < 0.5 && i > 0 ? i - 1 : i + 1) : i, nj: horizontal ? j : (random() < 0.5 && j > 0 ? j - 1 : j + 1), t: random(), speed: 80 + random() * 40, stop: 0, color: `hsl(${Math.floor(random() * 360)} 55% 55%)` };
    if (t.ni < 0 || t.nj < 0 || t.ni > GRID || t.nj > GRID) continue;
    const p = trafficPos(t);
    if (Math.hypot(p.x - avoid.x, p.y - avoid.y) < 300) continue;
    cars.push(t);
  }
  return cars;
}

export function nextObjective(kind, from, last, random) {
  let pick = null;
  for (let tries = 0; tries < 40 && !pick; tries++) {
    const p = nodePos(Math.floor(random() * (GRID + 1)), Math.floor(random() * (GRID + 1)));
    const d = Math.hypot(p.x - from.x, p.y - from.y);
    if (d >= 700 && d <= 1700 && !(last && p.x === last.x && p.y === last.y)) pick = p;
  }
  if (!pick) pick = from.x < WORLD / 2 ? nodePos(GRID, GRID) : nodePos(0, 0);
  return { kind, x: pick.x, y: pick.y };
}

export const payout = (timeLeft, hitsSince, kind) =>
  Math.round(Math.max(40, 100 + Math.round(clamp(timeLeft, 0, 30) * 2) - 10 * hitsSince) * (kind === "dropoff" ? 1.5 : 1));

export function createState(cfg, random) {
  const seed = Math.floor(random() * 2147483647);
  const start = nodePos(GRID / 2, GRID / 2);
  return {
    seed, time: 0, timeLeft: cfg.startTime, score: 0, done: 0, hitsSince: 0, totalHits: 0, hitCool: 0, nitro: 100, banner: 0, bannerText: "", distance: 0,
    car: { x: start.x, y: start.y, angle: 0, vx: 0, vy: 0 },
    traffic: spawnTraffic(cfg.trafficCount, start, random),
    obj: nextObjective(cfg.mode === "delivery" ? "pickup" : "checkpoint", start, null, random),
  };
}

const OBJECTIVE_KINDS = { checkpoint: ["checkpoint"], delivery: ["pickup", "dropoff"] };

// Validates a save on top of a fresh state: finite clamped numbers, grid-aligned traffic, an objective that fits the mode.
export function restoreState(saved, cfg, random) {
  const s = createState(cfg, random);
  if (!isObj(saved)) return s;
  const lo = CAR_R, hi = WORLD - CAR_R;
  overlay(s, saved, {
    seed: [0, 2147483647, true], time: [0, 1e6], timeLeft: [0, 600], score: [0, 1e6, true], done: [0, cfg.target, true], hitsSince: [0, 1e4, true],
    totalHits: [0, 1e6, true], hitCool: [0, 1], nitro: [0, 100], banner: [0, 3], distance: [0, 1e9],
  });
  if (typeof saved.bannerText === "string") s.bannerText = saved.bannerText.slice(0, 60);
  if (isObj(saved.car)) overlay(s.car, saved.car, { x: [lo, hi], y: [lo, hi], angle: [-Math.PI, Math.PI], vx: [-600, 600], vy: [-600, 600] });
  if (isObj(saved.obj) && OBJECTIVE_KINDS[cfg.mode === "delivery" ? "delivery" : "checkpoint"].includes(saved.obj.kind) && isNum(saved.obj.x) && isNum(saved.obj.y)) {
    s.obj = { kind: saved.obj.kind, x: Math.max(0, Math.min(WORLD, saved.obj.x)), y: Math.max(0, Math.min(WORLD, saved.obj.y)) };
  }
  if (Array.isArray(saved.traffic)) {
    const cars = [];
    for (const t of saved.traffic.slice(0, 60)) {
      if (!isObj(t)) continue;
      const g = {};
      overlay(g, t, { i: [0, GRID, true], j: [0, GRID, true], ni: [0, GRID, true], nj: [0, GRID, true], t: [0, 0.999], speed: [20, 200], stop: [0, 5] });
      if (["i", "j", "ni", "nj"].some((k) => !isNum(g[k])) || Math.abs(g.ni - g.i) + Math.abs(g.nj - g.j) !== 1) continue;
      cars.push({ i: g.i, j: g.j, ni: g.ni, nj: g.nj, t: g.t ?? 0, speed: g.speed ?? 100, stop: g.stop ?? 0, color: safeColor(t.color, "#94a3b8") });
    }
    if (cars.length) s.traffic = cars;
  }
  return s;
}

export function create({ settings = {}, saved, random = Math.random } = {}) {
  const cfg = buildConfig(settings);
  const s = restoreState(saved, cfg, random);
  const world = generateWorld(s.seed);
  const game = {
    level: 1,
    over: null,
    state: s,
    world,
    get score() { return s.score; },
    hud: () => [
      { label: "Time", value: `${Math.ceil(s.timeLeft)}s` },
      { label: cfg.mode === "delivery" ? "Deliveries" : "Checkpoints", value: `${s.done}/${cfg.target}` },
      { label: "Speed", value: `${Math.round(Math.hypot(s.car.vx, s.car.vy) * 0.4)} km/h` },
      { label: "Crashes", value: s.totalHits },
    ],
    snapshot: () => JSON.parse(JSON.stringify(s)),
    update(dt, input) {
      if (game.over) return;
      step(s, dt, input.down, cfg, world, random, game);
    },
    render(ctx) { drawFrame(ctx, s, cfg, world, game); },
  };
  return game;
}

// Arcade car physics: forward speed + lateral grip (weather lowers grip, grass lowers top speed).
export function driveCar(c, dt, keys, v, gripScale, boosting, grass) {
  const fx = Math.cos(c.angle), fy = Math.sin(c.angle), rx = -fy, ry = fx;
  let vF = c.vx * fx + c.vy * fy, vL = c.vx * rx + c.vy * ry;
  const top = v.top * (boosting ? 1.25 : 1) * (grass ? 0.6 : 1);
  if (keys.up || boosting) vF += v.accel * (boosting ? 1.6 : 1) * dt;
  if (keys.down) vF -= (vF > 0 ? v.accel * 2 : v.accel * 0.7) * dt;
  if (keys.brake) vF *= Math.exp(-3 * dt);
  vF -= vF * (grass ? 1.2 : 0.3) * dt;
  vF = clamp(vF, -top * 0.4, top);
  const dir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  const yaw = dir * v.steer * clamp(Math.abs(vF) / 110, 0, 1) * Math.sign(vF || 1) * dt;
  vL *= Math.exp(-v.grip * gripScale * (keys.brake ? 0.4 : 1) * dt);
  c.vx = fx * vF + rx * vL;
  c.vy = fy * vF + ry * vL;
  c.angle = wrapAngle(c.angle + yaw);
  c.x += c.vx * dt;
  c.y += c.vy * dt;
}

function crash(s, c, nx, ny, factor) {
  const vn = c.vx * nx + c.vy * ny;
  if (vn < 0) { c.vx -= 1.4 * vn * nx; c.vy -= 1.4 * vn * ny; }
  c.vx *= factor; c.vy *= factor;
  if (s.hitCool <= 0 && Math.abs(vn) > 40) {
    s.hitCool = 0.6;
    s.hitsSince++;
    s.totalHits++;
    beep(100, 0.12, { type: "sawtooth" });
  }
}

// One simulation step (exported for tests).
export function step(s, dt, keys, cfg, world, random, game) {
  s.time += dt;
  s.hitCool = Math.max(0, s.hitCool - dt);
  if (s.banner > 0) s.banner -= dt;
  s.timeLeft -= dt;
  const c = s.car;
  const boosting = !!keys.boost && s.nitro > 0;
  s.nitro = clamp(s.nitro + (boosting ? -35 : 8) * dt, 0, 100);
  const before = { x: c.x, y: c.y };
  driveCar(c, dt, keys, cfg.vehicle, cfg.weather.grip, boosting, !onRoad(c.x, c.y));

  const hit = resolveCircle(c, CAR_R, nearbyRects(world, c.x, c.y));
  if (hit) crash(s, c, hit.nx, hit.ny, 0.6);
  const lo = CAR_R, hi = WORLD - CAR_R;
  if (c.x < lo || c.x > hi || c.y < lo || c.y > hi) {
    const nx = c.x < lo ? 1 : c.x > hi ? -1 : 0, ny = c.y < lo ? 1 : c.y > hi ? -1 : 0;
    c.x = clamp(c.x, lo, hi); c.y = clamp(c.y, lo, hi);
    crash(s, c, nx, ny, 0.7);
  }
  s.distance += Math.hypot(c.x - before.x, c.y - before.y);

  for (const t of s.traffic) {
    const p = trafficPos(t);
    let blocked = t.stop > 0;
    t.stop = Math.max(0, t.stop - dt);
    if (!blocked) {
      for (const o of [{ x: c.x, y: c.y }, ...s.traffic.filter((u) => u !== t).map(trafficPos)]) {
        const ox = o.x - p.x, oy = o.y - p.y, along = ox * p.dx + oy * p.dy, across = Math.abs(ox * p.dy - oy * p.dx);
        if (along > 0 && along < 55 && across < 22) { blocked = true; break; }
      }
    }
    if (!blocked) {
      const a = nodePos(t.i, t.j), b = nodePos(t.ni, t.nj);
      t.t += (t.speed * dt) / Math.hypot(b.x - a.x, b.y - a.y);
      if (t.t >= 1) pickNext(t, random);
    }
    const q = trafficPos(t);
    const d = Math.hypot(c.x - q.x, c.y - q.y);
    if (d < CAR_R + 13) {
      const nx = (c.x - q.x) / (d || 1), ny = (c.y - q.y) / (d || 1);
      c.x = q.x + nx * (CAR_R + 13); c.y = q.y + ny * (CAR_R + 13);
      crash(s, c, nx, ny, 0.5);
      t.stop = 1.2;
    }
  }

  if (Math.hypot(c.x - s.obj.x, c.y - s.obj.y) < OBJECTIVE_R) reachObjective(s, cfg, random, game);
  if (!game.over && s.timeLeft <= 0) {
    s.timeLeft = 0;
    game.over = { completed: false, summary: `Time up with ${s.done}/${cfg.target} ${cfg.mode === "delivery" ? "deliveries" : "checkpoints"} and ${s.score} points.` };
  }
}

function reachObjective(s, cfg, random, game) {
  const o = s.obj, here = { x: o.x, y: o.y };
  beep(o.kind === "pickup" ? 600 : 800, 0.12);
  if (o.kind === "pickup") {
    s.timeLeft += 12;
    s.obj = nextObjective("dropoff", here, here, random);
    s.banner = 1.2; s.bannerText = "Parcel picked up";
    return;
  }
  const gained = payout(s.timeLeft, s.hitsSince, o.kind);
  s.score += gained;
  s.done++;
  s.timeLeft += o.kind === "dropoff" ? 18 : 14;
  s.hitsSince = 0;
  s.banner = 1.2; s.bannerText = `+${gained}`;
  if (s.done >= cfg.target) {
    s.score += COMPLETION_BONUS;
    game.over = { completed: true, summary: `All ${cfg.target} ${cfg.mode === "delivery" ? "deliveries" : "checkpoints"} done, ${s.totalHits} crashes.` };
    return;
  }
  s.obj = nextObjective(o.kind === "dropoff" ? "pickup" : "checkpoint", here, here, random);
}

const OBJECTIVE_COLORS = { checkpoint: "#facc15", pickup: "#38bdf8", dropoff: "#4ade80" };

function drawFrame(ctx, s, cfg, world, game) {
  const c = s.car;
  const camX = clamp(c.x, W / 2, WORLD - W / 2), camY = clamp(c.y, H / 2, WORLD - H / 2);
  ctx.fillStyle = "#1c3d2a";
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.translate(W / 2 - camX, H / 2 - camY);
  // Roads
  ctx.fillStyle = "#2f343e";
  for (let k = 0; k <= GRID; k++) {
    ctx.fillRect(k * BLOCK - ROAD / 2, 0, ROAD, WORLD);
    ctx.fillRect(0, k * BLOCK - ROAD / 2, WORLD, ROAD);
  }
  ctx.fillStyle = "#facc15";
  for (let k = 0; k <= GRID; k++) for (let m = 0; m < WORLD; m += 60) { ctx.fillRect(k * BLOCK - 1.5, m, 3, 30); ctx.fillRect(m, k * BLOCK - 1.5, 30, 3); }
  // Blocks
  const i0 = blockIndex(camX - W / 2), i1 = blockIndex(camX + W / 2), j0 = blockIndex(camY - H / 2), j1 = blockIndex(camY + H / 2);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const b = world.blocks[i][j];
    if (b.kind === "plaza") { ctx.fillStyle = "#3b4252"; ctx.fillRect(i * BLOCK + ROAD / 2 + 10, j * BLOCK + ROAD / 2 + 10, BLOCK - ROAD - 20, BLOCK - ROAD - 20); }
    if (b.kind === "park") { ctx.fillStyle = "#22663a"; ctx.fillRect(i * BLOCK + ROAD / 2 + 10, j * BLOCK + ROAD / 2 + 10, BLOCK - ROAD - 20, BLOCK - ROAD - 20); }
    for (const r of b.rects) { ctx.fillStyle = r.color; ctx.fillRect(r.x, r.y, r.w, r.h); if (b.kind === "building") { ctx.fillStyle = "rgba(255,255,255,0.08)"; ctx.fillRect(r.x + 4, r.y + 4, r.w - 8, r.h - 8); } }
  }
  // Objective ring
  const o = s.obj, pulse = 1 + Math.sin(s.time * 6) * 0.1;
  ctx.strokeStyle = OBJECTIVE_COLORS[o.kind];
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(o.x, o.y, OBJECTIVE_R * pulse, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = `${OBJECTIVE_COLORS[o.kind]}55`;
  ctx.fill();
  for (const t of s.traffic) {
    const p = trafficPos(t);
    drawCar(ctx, p.x, p.y, Math.atan2(p.dy, p.dx), t.color, 12);
  }
  drawCar(ctx, c.x, c.y, c.angle, cfg.vehicle.color, 14);
  ctx.restore();

  if (cfg.weatherKey === "rain") {
    ctx.strokeStyle = "rgba(186,230,253,0.35)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let k = 0; k < 70; k++) { const x = (k * 97 + s.time * 120) % W, y = (k * 53 + s.time * 700) % H; ctx.moveTo(x, y); ctx.lineTo(x - 4, y + 14); }
    ctx.stroke();
  }
  if (cfg.weatherKey === "night") {
    const g = ctx.createRadialGradient(c.x - camX + W / 2, c.y - camY + H / 2, 60, c.x - camX + W / 2, c.y - camY + H / 2, 330);
    g.addColorStop(0, "rgba(2,6,23,0)");
    g.addColorStop(1, "rgba(2,6,23,0.9)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  drawHud(ctx, s, cfg, camX, camY, game);
}

function drawCar(ctx, x, y, angle, color, half) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = color;
  ctx.fillRect(-half, -half * 0.55, half * 2, half * 1.1);
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(-half * 0.1, -half * 0.42, half * 0.6, half * 0.84);
  ctx.fillStyle = "#fef08a";
  ctx.fillRect(half - 2, -half * 0.5, 3, 3);
  ctx.fillRect(half - 2, half * 0.5 - 3, 3, 3);
  ctx.restore();
}

function drawHud(ctx, s, cfg, camX, camY, game) {
  const c = s.car, o = s.obj;
  // Direction arrow around the player towards the objective.
  const a = Math.atan2(o.y - c.y, o.x - c.x), px = c.x - camX + W / 2, py = c.y - camY + H / 2;
  if (Math.hypot(o.x - c.x, o.y - c.y) > 90) {
    ctx.save();
    ctx.translate(px + Math.cos(a) * 52, py + Math.sin(a) * 52);
    ctx.rotate(a);
    ctx.fillStyle = OBJECTIVE_COLORS[o.kind];
    ctx.beginPath();
    ctx.moveTo(10, 0); ctx.lineTo(-6, -8); ctx.lineTo(-6, 8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  // Minimap
  const mx = W - 160, my = 10, size = 150, k = size / WORLD;
  ctx.fillStyle = "rgba(2,6,23,0.8)";
  ctx.fillRect(mx - 3, my - 3, size + 6, size + 6);
  ctx.strokeStyle = "#64748b";
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i <= GRID; i++) { ctx.moveTo(mx + i * BLOCK * k, my); ctx.lineTo(mx + i * BLOCK * k, my + size); ctx.moveTo(mx, my + i * BLOCK * k); ctx.lineTo(mx + size, my + i * BLOCK * k); }
  ctx.stroke();
  ctx.fillStyle = "#94a3b8";
  for (const t of s.traffic) { const p = trafficPos(t); ctx.fillRect(mx + p.x * k - 1, my + p.y * k - 1, 2, 2); }
  ctx.fillStyle = OBJECTIVE_COLORS[o.kind];
  ctx.beginPath();
  ctx.arc(mx + o.x * k, my + o.y * k, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(mx + c.x * k - 3, my + c.y * k - 3, 6, 6);
  const label = o.kind === "pickup" ? "Pick up the parcel" : o.kind === "dropoff" ? "Deliver the parcel" : "Reach the checkpoint";
  text(ctx, label, 16, 28, { size: 16, color: OBJECTIVE_COLORS[o.kind] });
  ctx.fillStyle = "#0ea5e9";
  ctx.fillRect(16, H - 22, s.nitro * 1.2, 8);
  text(ctx, "NITRO", 16, H - 28, { size: 11, color: "#7dd3fc" });
  if (s.banner > 0) text(ctx, s.bannerText, W / 2, 100, { size: 36, color: "#4ade80", align: "center", weight: "800" });
  if (game.over) text(ctx, game.over.completed ? "SHIFT COMPLETE!" : "TIME UP", W / 2, H / 2, { size: 48, color: "#fbbf24", align: "center", weight: "800" });
}

export default { width: W, height: H, create };
