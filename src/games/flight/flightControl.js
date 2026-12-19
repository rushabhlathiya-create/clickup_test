import { clamp, createParticles, text, wrapAngle } from "../../platform/draw.js";
import { beep } from "../../platform/sound.js";
import { finite, isObj, list } from "./flightKit.js";

// Flight Control Simulator: top-down air traffic control. Draw a route for each plane by dragging from it,
// line it up with a runway and keep them apart. A mid-air collision (or an empty tank) ends the shift.
export const W = 800;
export const H = 480;

export const PLANE_TYPES = {
  prop: { label: "Prop", speed: 42, radius: 9, turn: 2.6, fuel: 95, points: 10, color: "#38bdf8", needsLong: false },
  jet: { label: "Jet", speed: 68, radius: 11, turn: 1.9, fuel: 75, points: 15, color: "#f472b6", needsLong: true },
};
export const AIRPORTS = {
  single: [{ x: 250, y: 250, angle: 0, len: 210, long: true }],
  dual: [{ x: 230, y: 150, angle: 0, len: 190, long: true }, { x: 590, y: 340, angle: Math.PI, len: 130, long: false }],
  cross: [{ x: 200, y: 330, angle: -0.35, len: 200, long: true }, { x: 560, y: 110, angle: Math.PI / 2 + 0.2, len: 140, long: false }],
};
export const TRAFFIC = { light: 6, normal: 4.5, heavy: 3.2 };
export const SEPARATION = { relaxed: 28, standard: 38, strict: 50 };
const MIN_INTERVAL = 1.8, MAX_PLANES = 12, LAND_SPEED = 55, CAPTURE_R = 20, CAPTURE_ANGLE = 0.7, MAX_PATH = 90;

export const config = (settings = {}) => ({
  runways: AIRPORTS[settings.airport] ?? AIRPORTS.dual,
  interval: TRAFFIC[settings.traffic] ?? TRAFFIC.normal,
  sepR: SEPARATION[settings.separation] ?? SEPARATION.standard,
  fleet: ["props", "jets", "mixed"].includes(settings.fleet) ? settings.fleet : "mixed",
});

export function initState() {
  return { planes: [], nextId: 1, time: 0, spawnIn: 1.2, landed: 0, points: 0, breaches: 0, breachPairs: [], busy: [], drawing: null, over: false };
}

// Validate a saved state (untrusted JSON); anything malformed falls back to a fresh shift.
export function restoreState(saved, cfg) {
  if (!isObj(saved) || !Array.isArray(saved.planes)) return initState();
  const int = (v, def, hi) => Math.round(finite(v, def, 0, hi));
  const planes = list(saved.planes, MAX_PLANES, (p) => {
    if (!isObj(p) || !Object.hasOwn(PLANE_TYPES, p.type) || !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.heading)) return null;
    const rw = Math.round(finite(p.rw, -1, -1, 100));
    const landing = p.state === "landing" && rw >= 0 && rw < cfg.runways.length;
    return {
      id: int(p.id, 0, 1e9), type: p.type, x: clamp(p.x, -1e4, 1e4), y: clamp(p.y, -1e4, 1e4), heading: wrapAngle(clamp(p.heading, -100, 100)),
      path: list(p.path, MAX_PATH, (q) => (isObj(q) && Number.isFinite(q.x) && Number.isFinite(q.y) ? { x: clamp(q.x, -1e4, 1e4), y: clamp(q.y, -1e4, 1e4) } : null)),
      fuel: finite(p.fuel, PLANE_TYPES[p.type].fuel, 0, 1000), state: landing ? "landing" : "air", rw: landing ? rw : -1, along: landing ? finite(p.along, 0, 0, 1e4) : 0,
    };
  });
  const ids = new Set();
  for (const p of planes) { while (ids.has(p.id)) p.id++; ids.add(p.id); }
  const drawing = Number.isFinite(saved.drawing) && ids.has(saved.drawing) ? saved.drawing : null;
  return {
    planes, nextId: Math.max(int(saved.nextId, 1, 1e9), ...planes.map((p) => p.id + 1)), time: finite(saved.time, 0, 0, 1e7), spawnIn: finite(saved.spawnIn, 1.2, -10, 100),
    landed: int(saved.landed, 0, 1e5), points: finite(saved.points, 0, 0, 1e6), breaches: int(saved.breaches, 0, 1e5), breachPairs: list(saved.breachPairs, 100, (k) => (typeof k === "string" ? k.slice(0, 24) : null)),
    busy: list(saved.busy, cfg.runways.length, (b) => finite(b, 0, 0, 100)), drawing, over: false,
  };
}

export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const runwayEnd = (rw) => ({ x: rw.x + Math.cos(rw.angle) * rw.len, y: rw.y + Math.sin(rw.angle) * rw.len });
export const canUseRunway = (type, rw) => !PLANE_TYPES[type].needsLong || rw.long;

// Create a plane on a random screen edge aimed roughly at the airport; returns null when no free spot is found.
export function spawnPlane(s, cfg, random) {
  const types = cfg.fleet === "props" ? ["prop"] : cfg.fleet === "jets" ? ["jet"] : random() < 0.6 ? ["prop"] : ["jet"];
  const type = types[0];
  for (let attempt = 0; attempt < 8; attempt++) {
    const edge = Math.floor(random() * 4), t = random();
    const pos = [{ x: t * W, y: -10 }, { x: W + 10, y: t * H }, { x: t * W, y: H + 10 }, { x: -10, y: t * H }][edge];
    if (s.planes.some((p) => dist(p, pos) < 90)) continue;
    const heading = Math.atan2(H / 2 - pos.y, W / 2 - pos.x) + (random() - 0.5) * 1.1;
    const plane = { id: s.nextId++, type, x: pos.x, y: pos.y, heading, path: [], fuel: PLANE_TYPES[type].fuel, state: "air", rw: -1, along: 0 };
    s.planes.push(plane);
    return plane;
  }
  return null;
}

export function pickPlane(s, x, y, radius = 30) {
  let best = null, bestD = radius;
  for (const p of s.planes) {
    if (p.state !== "air") continue;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bestD) { best = p; bestD = d; }
  }
  return best;
}

// Pointer handling: press near a plane to start a new route, drag to extend it, release to commit.
export function handlePointer(s, pointer) {
  if (!pointer) return;
  if (pointer.clicked && pointer.down) {
    const p = pickPlane(s, pointer.x, pointer.y);
    if (p) { s.drawing = p.id; p.path = []; }
  }
  if (!pointer.down) { s.drawing = null; return; }
  const p = s.planes.find((q) => q.id === s.drawing);
  if (!p) { s.drawing = null; return; }
  const last = p.path.length ? p.path[p.path.length - 1] : p;
  if (Math.hypot(pointer.x - last.x, pointer.y - last.y) >= 12 && p.path.length < MAX_PATH) p.path.push({ x: Math.round(pointer.x), y: Math.round(pointer.y) });
}

// Steer along the route; planes straying off screen are turned back toward the centre.
export function movePlane(p, dt) {
  const t = PLANE_TYPES[p.type];
  const outside = p.x < -30 || p.x > W + 30 || p.y < -30 || p.y > H + 30;
  let desired = p.heading;
  if (outside) { desired = Math.atan2(H / 2 - p.y, W / 2 - p.x); p.path = []; }
  else if (p.path.length) {
    const wp = p.path[0];
    if (Math.hypot(wp.x - p.x, wp.y - p.y) < 10) p.path.shift();
    if (p.path.length) desired = Math.atan2(p.path[0].y - p.y, p.path[0].x - p.x);
  }
  const diff = wrapAngle(desired - p.heading);
  p.heading = wrapAngle(p.heading + clamp(diff, -t.turn * dt, t.turn * dt));
  p.x += Math.cos(p.heading) * t.speed * dt;
  p.y += Math.sin(p.heading) * t.speed * dt;
}

// Is the plane lined up on a free runway threshold? Returns the runway index or -1.
export function landingRunway(p, cfg, busy) {
  for (let i = 0; i < cfg.runways.length; i++) {
    const rw = cfg.runways[i];
    if ((busy[i] ?? 0) > 0 || !canUseRunway(p.type, rw)) continue;
    if (Math.hypot(p.x - rw.x, p.y - rw.y) <= CAPTURE_R && Math.abs(wrapAngle(p.heading - rw.angle)) <= CAPTURE_ANGLE) return i;
  }
  return -1;
}

// One simulation step (exported for tests).
export function step(s, dt, input, cfg, random, game, particles) {
  if (game.over) return;
  s.time += dt;
  handlePointer(s, input?.pointer);
  s.spawnIn -= dt;
  if (s.spawnIn <= 0 && s.planes.length < MAX_PLANES) {
    spawnPlane(s, cfg, random);
    s.spawnIn = Math.max(MIN_INTERVAL, cfg.interval * Math.pow(0.97, s.landed)) * (0.7 + random() * 0.6);
  }
  for (let i = 0; i < cfg.runways.length; i++) s.busy[i] = Math.max(0, (s.busy[i] ?? 0) - dt);
  for (const p of s.planes) {
    if (p.state === "landing") {
      p.along += LAND_SPEED * dt;
      const rw = cfg.runways[p.rw];
      p.x = rw.x + Math.cos(rw.angle) * p.along;
      p.y = rw.y + Math.sin(rw.angle) * p.along;
      if (p.along >= rw.len) p.state = "done";
      continue;
    }
    p.fuel -= dt;
    movePlane(p, dt);
    const rwIdx = landingRunway(p, cfg, s.busy);
    if (rwIdx >= 0) {
      p.state = "landing"; p.rw = rwIdx; p.along = 0; p.path = [];
      p.heading = cfg.runways[rwIdx].angle;
      s.busy[rwIdx] = cfg.runways[rwIdx].len / LAND_SPEED + 0.4;
      s.landed++;
      s.points += PLANE_TYPES[p.type].points;
      beep(660, 0.08);
    }
    if (p.fuel <= 0) { endGame(s, game, particles, p, `Flight ${p.id} ran out of fuel after ${s.landed} landings.`); return; }
  }
  s.planes = s.planes.filter((p) => p.state !== "done");
  checkConflicts(s, cfg, game, particles);
}

// Separation breaches cost points once per pair; touching planes end the game.
export function checkConflicts(s, cfg, game, particles) {
  const air = s.planes.filter((p) => p.state === "air");
  const nowPairs = [];
  for (let i = 0; i < air.length; i++) {
    for (let j = i + 1; j < air.length; j++) {
      const a = air[i], b = air[j], d = dist(a, b);
      if (d < (PLANE_TYPES[a.type].radius + PLANE_TYPES[b.type].radius) * 0.8) {
        endGame(s, game, particles, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, `Mid-air collision after ${s.landed} safe landings.`);
        return;
      }
      if (d < cfg.sepR) {
        const key = `${a.id}-${b.id}`;
        nowPairs.push(key);
        if (!s.breachPairs.includes(key)) { s.breaches++; s.points = Math.max(0, s.points - 5); beep(200, 0.1, { type: "sawtooth" }); }
      }
    }
  }
  s.breachPairs = nowPairs;
}

function endGame(s, game, particles, at, summary) {
  game.over = { completed: false, summary };
  particles?.burst(at.x, at.y, 40, { speed: 160, life: 0.9, color: "#fb923c" });
  beep(80, 0.4, { type: "sawtooth", volume: 0.08 });
}

export function create({ settings = {}, saved, random = Math.random } = {}) {
  const cfg = config(settings);
  const s = saved ? restoreState(saved, cfg) : initState();
  const particles = createParticles(120);
  const game = {
    over: null,
    state: s,
    get level() { return 1 + Math.floor(s.landed / 8); },
    get score() { return Math.max(0, Math.round(s.points)); },
    hud: () => [
      { label: "Landed", value: s.landed },
      { label: "In the air", value: s.planes.filter((p) => p.state === "air").length },
      { label: "Separation breaches", value: s.breaches },
    ],
    snapshot: () => JSON.parse(JSON.stringify(s)),
    update(dt, input) {
      const reps = input?.down?.boost ? 2 : 1;
      for (let k = 0; k < reps && !game.over; k++) step(s, dt, k === 0 ? input : { pointer: input?.pointer }, cfg, random, game, particles);
      particles.update(dt);
    },
    render(ctx) { drawFrame(ctx, s, cfg, particles, game); },
  };
  return game;
}

function drawPlane(ctx, p, selected, inBreach) {
  const t = PLANE_TYPES[p.type];
  ctx.save();
  ctx.translate(p.x, p.y);
  if (inBreach) { ctx.strokeStyle = "#ef4444"; ctx.beginPath(); ctx.arc(0, 0, t.radius + 8, 0, Math.PI * 2); ctx.stroke(); }
  if (selected) { ctx.strokeStyle = "#fde047"; ctx.beginPath(); ctx.arc(0, 0, t.radius + 5, 0, Math.PI * 2); ctx.stroke(); }
  ctx.rotate(p.heading);
  ctx.fillStyle = p.state === "landing" ? "#94a3b8" : t.color;
  ctx.beginPath();
  ctx.moveTo(t.radius, 0);
  ctx.lineTo(-t.radius * 0.8, t.radius * 0.7);
  ctx.lineTo(-t.radius * 0.4, 0);
  ctx.lineTo(-t.radius * 0.8, -t.radius * 0.7);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  if (p.state === "air" && p.fuel < 25) text(ctx, `${Math.max(0, Math.ceil(p.fuel))}s`, p.x, p.y - t.radius - 6, { size: 11, align: "center", color: p.fuel < 12 ? "#f87171" : "#fbbf24" });
}

function drawFrame(ctx, s, cfg, particles, game) {
  ctx.fillStyle = "#052e16";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(74,222,128,0.12)";
  for (let x = 0; x < W; x += 50) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
  for (let y = 0; y < H; y += 50) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  cfg.runways.forEach((rw, i) => {
    const end = runwayEnd(rw);
    ctx.lineCap = "round";
    ctx.strokeStyle = (s.busy[i] ?? 0) > 0 ? "#92400e" : "#334155";
    ctx.lineWidth = rw.long ? 16 : 11;
    ctx.beginPath(); ctx.moveTo(rw.x, rw.y); ctx.lineTo(end.x, end.y); ctx.stroke();
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 8]);
    ctx.beginPath(); ctx.moveTo(rw.x, rw.y); ctx.lineTo(end.x, end.y); ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 1;
    ctx.lineCap = "butt";
    // approach funnel
    ctx.fillStyle = "rgba(250,204,21,0.08)";
    ctx.beginPath();
    ctx.moveTo(rw.x, rw.y);
    ctx.lineTo(rw.x - Math.cos(rw.angle - 0.35) * 90, rw.y - Math.sin(rw.angle - 0.35) * 90);
    ctx.lineTo(rw.x - Math.cos(rw.angle + 0.35) * 90, rw.y - Math.sin(rw.angle + 0.35) * 90);
    ctx.fill();
    text(ctx, rw.long ? "LONG" : "SHORT", rw.x + Math.cos(rw.angle) * rw.len * 0.5 - 14, rw.y + Math.sin(rw.angle) * rw.len * 0.5 - 14, { size: 10, color: "#94a3b8" });
  });
  for (const p of s.planes) {
    if (p.path.length) {
      ctx.strokeStyle = PLANE_TYPES[p.type].color;
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      for (const q of p.path) ctx.lineTo(q.x, q.y);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
  for (const p of s.planes) drawPlane(ctx, p, s.drawing === p.id, s.breachPairs.some((k) => k.split("-").includes(String(p.id))));
  particles.draw(ctx);
  text(ctx, `Landed ${s.landed}   Breaches ${s.breaches}`, 12, 22, { size: 14, color: "#bbf7d0" });
  if (!s.planes.length && s.time < 4) text(ctx, "Drag from a plane to draw its route into a runway threshold", W / 2, H - 24, { size: 14, align: "center", color: "#fde68a" });
  if (game.over) text(ctx, "COLLISION", W / 2, H / 2, { size: 34, align: "center", color: "#f87171" });
}

export default { width: W, height: H, create };
