import { clamp, polygonsOverlap, rectCorners, roundRect, text, wrapAngle } from "../../platform/draw.js";

// Shared top-down vehicle physics for the Car Crash & Destruction games:
// oriented-box bodies, SAT collision response with impulses, per-zone damage and drawing helpers.
// Units: pixels and seconds. Heading 0 points to +x, positive angles turn clockwise on screen (y is down).
export const KMH = 0.45;
export const toKmh = (v) => v * KMH;
export const ZONES = ["front", "rear", "left", "right", "engine", "wheels"];

export const VEHICLES = {
  sedan: { label: "Sedan", mass: 12, len: 44, wid: 22, accel: 230, top: 300, brake: 360, steer: 2.5, grip: 6, tough: 1, color: "#3b82f6" },
  sports: { label: "Sports car", mass: 10, len: 42, wid: 21, accel: 340, top: 390, brake: 420, steer: 2.9, grip: 7.5, tough: 0.75, color: "#ef4444" },
  suv: { label: "SUV", mass: 18, len: 48, wid: 25, accel: 200, top: 280, brake: 320, steer: 2.1, grip: 5.5, tough: 1.5, color: "#22c55e" },
  pickup: { label: "Pickup", mass: 23, len: 52, wid: 26, accel: 190, top: 265, brake: 300, steer: 1.9, grip: 5, tough: 1.9, color: "#f59e0b" },
  truck: { label: "Heavy truck", mass: 42, len: 66, wid: 30, accel: 140, top: 225, brake: 260, steer: 1.4, grip: 4.5, tough: 3, color: "#a855f7" },
};
export const vehicleOptions = Object.entries(VEHICLES).map(([value, v]) => ({ value, label: v.label }));
export const vehicleFor = (key) => VEHICLES[key] ?? VEHICLES.sedan;

// Reads a numeric setting defensively (settings may arrive as strings).
export function numSetting(value, fallback, min = -Infinity, max = Infinity) {
  const n = Number(value);
  return Number.isFinite(n) ? clamp(n, min, max) : fallback;
}

export function emptyZones() {
  return { front: 0, rear: 0, left: 0, right: 0, engine: 0, wheels: 0 };
}

// A rigid body. mass = Infinity makes it immovable scenery.
export function makeBody({ x = 0, y = 0, heading = 0, len = 44, wid = 22, mass = 12, tough = 1, color = "#94a3b8", kind = "car", grip = 6, accel = 200, top = 280, brake = 320, steer = 2.4 } = {}) {
  const fixed = !Number.isFinite(mass);
  const inertia = fixed ? Infinity : (mass * (len * len + wid * wid)) / 12;
  return {
    kind, x, y, h: heading, vx: 0, vy: 0, w: 0, len, wid, mass, tough, color, grip, accel, top, brake, steer,
    invMass: fixed ? 0 : 1 / mass, invI: fixed ? 0 : 1 / inertia,
    zones: emptyZones(), dents: [], wheelBias: 1,
  };
}

export function createCar(type, x, y, heading = 0, extra = {}) {
  const v = vehicleFor(type);
  return makeBody({ ...v, x, y, heading, kind: "car", ...extra });
}

export const corners = (b) => rectCorners(b.x, b.y, b.len, b.wid, b.h);
export const speedOf = (b) => Math.hypot(b.vx, b.vy);
export const forwardSpeed = (b) => b.vx * Math.cos(b.h) + b.vy * Math.sin(b.h);

function pointInPoly(p, poly) {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (cross !== 0) {
      const s = cross > 0 ? 1 : -1;
      if (sign && s !== sign) return false;
      sign = s;
    }
  }
  return true;
}

// Minimum-translation vector between two convex polygons; normal points from a to b.
export function satMtv(polyA, polyB, centerA, centerB) {
  let best = null;
  for (const poly of [polyA, polyB]) {
    for (let i = 0; i < poly.length; i++) {
      const p1 = poly[i], p2 = poly[(i + 1) % poly.length];
      let ax = p2.y - p1.y, ay = p1.x - p2.x;
      const l = Math.hypot(ax, ay) || 1;
      ax /= l; ay /= l;
      let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
      for (const p of polyA) { const d = p.x * ax + p.y * ay; minA = Math.min(minA, d); maxA = Math.max(maxA, d); }
      for (const p of polyB) { const d = p.x * ax + p.y * ay; minB = Math.min(minB, d); maxB = Math.max(maxB, d); }
      const overlap = Math.min(maxA, maxB) - Math.max(minA, minB);
      if (overlap <= 0) return null;
      if (!best || overlap < best.depth) best = { nx: ax, ny: ay, depth: overlap };
    }
  }
  if (best.nx * (centerB.x - centerA.x) + best.ny * (centerB.y - centerA.y) < 0) { best.nx = -best.nx; best.ny = -best.ny; }
  return best;
}

// Resolves a collision between two bodies (positional correction + impulse + friction).
// Returns null when they do not touch, otherwise { speed (closing speed along the normal), point, nx, ny, depth }.
export function collideBodies(a, b, restitution = 0.25) {
  const invSum = a.invMass + b.invMass;
  if (invSum === 0) return null;
  const reach = (Math.hypot(a.len, a.wid) + Math.hypot(b.len, b.wid)) / 2;
  if (Math.hypot(a.x - b.x, a.y - b.y) > reach) return null;
  const pa = corners(a), pb = corners(b);
  if (!polygonsOverlap(pa, pb)) return null;
  const m = satMtv(pa, pb, a, b);
  if (!m) return null;
  const inside = [...pa.filter((p) => pointInPoly(p, pb)), ...pb.filter((p) => pointInPoly(p, pa))];
  const point = inside.length
    ? { x: inside.reduce((s, p) => s + p.x, 0) / inside.length, y: inside.reduce((s, p) => s + p.y, 0) / inside.length }
    : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const { nx, ny, depth } = m;
  const sa = a.invMass / invSum, sb = b.invMass / invSum;
  a.x -= nx * depth * sa; a.y -= ny * depth * sa;
  b.x += nx * depth * sb; b.y += ny * depth * sb;

  const rax = point.x - a.x, ray = point.y - a.y, rbx = point.x - b.x, rby = point.y - b.y;
  const vax = a.vx - a.w * ray, vay = a.vy + a.w * rax;
  const vbx = b.vx - b.w * rby, vby = b.vy + b.w * rbx;
  const rvx = vbx - vax, rvy = vby - vay;
  const vn = rvx * nx + rvy * ny;
  if (vn >= 0) return { speed: 0, point, nx, ny, depth };
  const e = -vn < 30 ? 0 : restitution;
  const raN = rax * ny - ray * nx, rbN = rbx * ny - rby * nx;
  const j = (-(1 + e) * vn) / (invSum + raN * raN * a.invI + rbN * rbN * b.invI);
  applyImpulse(a, b, point, nx * j, ny * j);
  // Coulomb-style friction along the contact tangent.
  const tx = -ny, ty = nx;
  const vt = rvx * tx + rvy * ty;
  const raT = rax * ty - ray * tx, rbT = rbx * ty - rby * tx;
  const jt = clamp(-vt / (invSum + raT * raT * a.invI + rbT * rbT * b.invI), -0.25 * j, 0.25 * j);
  applyImpulse(a, b, point, tx * jt, ty * jt);
  return { speed: -vn, point, nx, ny, depth };
}

function applyImpulse(a, b, point, ix, iy) {
  a.vx -= ix * a.invMass; a.vy -= iy * a.invMass;
  a.w -= ((point.x - a.x) * iy - (point.y - a.y) * ix) * a.invI;
  b.vx += ix * b.invMass; b.vy += iy * b.invMass;
  b.w += ((point.x - b.x) * iy - (point.y - b.y) * ix) * b.invI;
}

function reflect(b, nx, ny, e, point) {
  const vn = b.vx * nx + b.vy * ny;
  if (vn >= 0) return 0;
  const k = -vn < 30 ? 1 : 1 + e;
  b.vx -= k * vn * nx; b.vy -= k * vn * ny;
  b.vx *= 0.94; b.vy *= 0.94; b.w *= 0.7;
  return { speed: -vn, point, nx, ny };
}

// Keeps a body inside an axis-aligned rectangle {x,y,w,h}. Returns the strongest impact or null.
export function boundsRect(b, rect, e = 0.3) {
  let hit = null;
  for (const [nx, ny, side] of [[1, 0, "l"], [-1, 0, "r"], [0, 1, "t"], [0, -1, "b"]]) {
    let deepest = 0, point = null;
    for (const p of corners(b)) {
      const pen = side === "l" ? rect.x - p.x : side === "r" ? p.x - (rect.x + rect.w) : side === "t" ? rect.y - p.y : p.y - (rect.y + rect.h);
      if (pen > deepest) { deepest = pen; point = p; }
    }
    if (deepest > 0) {
      b.x += nx * deepest; b.y += ny * deepest;
      const impact = reflect(b, nx, ny, e, point);
      if (impact && (!hit || impact.speed > hit.speed)) hit = impact;
    }
  }
  return hit;
}

// Keeps a body inside a circular arena.
export function boundsCircle(b, cx, cy, radius, e = 0.3) {
  let deepest = 0, point = null;
  for (const p of corners(b)) {
    const pen = Math.hypot(p.x - cx, p.y - cy) - radius;
    if (pen > deepest) { deepest = pen; point = p; }
  }
  if (!point) return null;
  const d = Math.hypot(point.x - cx, point.y - cy) || 1;
  const nx = (cx - point.x) / d, ny = (cy - point.y) / d;
  b.x += nx * deepest; b.y += ny * deepest;
  return reflect(b, nx, ny, e, point);
}

// ----- damage ---------------------------------------------------------------------------------

export const damageTotal = (b) => ZONES.reduce((s, z) => s + b.zones[z], 0);
// 100 = pristine, 0 = wrecked.
export const health = (b) => {
  const z = b.zones;
  return clamp(100 - 0.3 * (z.front + z.rear + z.left + z.right) - 0.25 * z.engine - 0.15 * z.wheels, 0, 100);
};

export function zoneAt(b, point) {
  const dx = point.x - b.x, dy = point.y - b.y, c = Math.cos(b.h), s = Math.sin(b.h);
  const lx = dx * c + dy * s, ly = -dx * s + dy * c;
  const zone = Math.abs(lx) / (b.len / 2) > Math.abs(ly) / (b.wid / 2) ? (lx > 0 ? "front" : "rear") : ly > 0 ? "right" : "left";
  return { zone, lx, ly };
}

// Converts an impact into zone damage (energy ~ speed^2, shared by the mass ratio, divided by toughness).
// Returns { zone, amount (damage to the struck zone), total (damage added across all zones) }; zone null for taps.
export function applyDamage(b, point, speed, otherMass = Infinity, { scale = 1, minSpeed = 25, cap = 60 } = {}) {
  if (speed < minSpeed) return { zone: null, amount: 0, total: 0 };
  const ratio = Number.isFinite(otherMass) ? otherMass / (otherMass + b.mass) : 1;
  const raw = clamp((0.0012 * speed * speed * ratio * scale) / b.tough, 0, cap);
  const { zone, lx, ly } = zoneAt(b, point);
  const before = damageTotal(b);
  const z = b.zones;
  z[zone] = Math.min(100, z[zone] + raw);
  if (zone === "front") z.engine = Math.min(100, z.engine + raw * 0.6);
  else if (zone === "rear") z.engine = Math.min(100, z.engine + raw * 0.15);
  else z.engine = Math.min(100, z.engine + raw * 0.08);
  if (Math.abs(lx) > b.len * 0.3 && Math.abs(ly) > b.wid * 0.3) z.wheels = Math.min(100, z.wheels + raw * 0.45);
  b.dents.push({ lx: clamp(lx, -b.len / 2, b.len / 2), ly: clamp(ly, -b.wid / 2, b.wid / 2), r: clamp(raw / 5 + 2, 2, 8) });
  if (b.dents.length > 18) b.dents.shift();
  return { zone, amount: raw, total: damageTotal(b) - before };
}

// How accumulated zone damage degrades driving.
export function damageEffects(b) {
  const z = b.zones;
  const wheelPull = b.wheelBias * (z.wheels / 100) * 0.35;
  return {
    power: 1 - 0.75 * (z.engine / 100),
    gripScale: 1 - 0.4 * (z.wheels / 100),
    steerScale: 1 - 0.3 * (z.wheels / 100),
    pull: clamp(((z.right - z.left) / 100) * 0.4 + wheelPull, -0.6, 0.6),
    smoking: z.engine > 45,
    burning: z.engine > 85,
  };
}

// ----- movement -------------------------------------------------------------------------------

// ctrl: { throttle -1..1, steer -1..1, brake 0..1, handbrake, boost, surface (grip multiplier) }
export function driveCar(b, dt, ctrl = {}) {
  const fe = damageEffects(b);
  const c = Math.cos(b.h), s = Math.sin(b.h);
  let fwd = b.vx * c + b.vy * s, lat = -b.vx * s + b.vy * c;
  const throttle = clamp(ctrl.throttle ?? 0, -1, 1);
  const power = b.accel * fe.power * (ctrl.boost ? 1.7 : 1);
  const top = b.top * (0.55 + 0.45 * fe.power) * (ctrl.boost ? 1.25 : 1);
  if (throttle > 0) fwd += throttle * power * clamp(1 - fwd / top, 0, 1) * dt;
  else if (throttle < 0) {
    if (fwd > 8) fwd -= b.brake * -throttle * dt;
    else fwd += throttle * power * 0.6 * clamp(1 + fwd / (top * 0.35), 0, 1) * dt;
  }
  if (ctrl.brake) fwd -= Math.sign(fwd) * Math.min(Math.abs(fwd), b.brake * 1.3 * ctrl.brake * dt);
  fwd -= fwd * 0.08 * dt + Math.sign(fwd) * Math.min(Math.abs(fwd), 6 * dt);
  lat *= Math.exp(-b.grip * fe.gripScale * (ctrl.surface ?? 1) * (ctrl.handbrake ? 0.3 : 1) * dt);
  const speedFactor = clamp(fwd / 90, -1, 1) * (1 - 0.35 * clamp(Math.abs(fwd) / b.top, 0, 1));
  const steerIn = clamp((ctrl.steer ?? 0) + fe.pull, -1, 1);
  b.w += (steerIn * b.steer * speedFactor * fe.steerScale - b.w) * Math.min(1, 7 * dt);
  b.h += b.w * dt;
  const c2 = Math.cos(b.h), s2 = Math.sin(b.h);
  b.vx = fwd * c2 - lat * s2;
  b.vy = fwd * s2 + lat * c2;
  b.x += b.vx * dt;
  b.y += b.vy * dt;
}

// Holds a target forward speed (used by scripted traffic).
export function cruise(b, dt, targetSpeed, steer = 0) {
  driveCar(b, dt, { throttle: clamp((targetSpeed - forwardSpeed(b)) / 40, -1, 1), steer });
}

// Coasting motion for bodies nobody drives (wrecks, crates, debris).
export function stepFree(b, dt, drag = 1.3, spinDrag = 2.2) {
  if (b.invMass === 0) return;
  const k = Math.exp(-drag * dt);
  b.vx *= k; b.vy *= k; b.w *= Math.exp(-spinDrag * dt);
  if (Math.hypot(b.vx, b.vy) < 3) { b.vx = 0; b.vy = 0; }
  b.x += b.vx * dt; b.y += b.vy * dt; b.h += b.w * dt;
}

// ----- effects --------------------------------------------------------------------------------

export function crashFx(particles, point, speed, random = Math.random) {
  const n = Math.min(22, Math.round(speed / 9));
  if (n <= 0) return;
  particles.burst(point.x, point.y, n, { speed: 120 + speed * 0.5, life: 0.45, size: 2.5, color: "#fde047" }, random);
  particles.burst(point.x, point.y, Math.ceil(n / 3), { speed: 70, life: 0.9, size: 4, color: "#64748b", gravity: 0 }, random);
}

// Smoke / flames from a damaged engine. Mutates only the body's fx timer.
export function damageFx(particles, b, dt, random = Math.random) {
  const fe = damageEffects(b);
  if (!fe.smoking) return;
  b.fxT = (b.fxT ?? 0) - dt;
  if (b.fxT > 0) return;
  b.fxT = fe.burning ? 0.04 : 0.1;
  const px = b.x + Math.cos(b.h) * b.len * 0.35, py = b.y + Math.sin(b.h) * b.len * 0.35;
  particles.spawn({ x: px + (random() - 0.5) * 6, y: py + (random() - 0.5) * 6, vx: (random() - 0.5) * 18, vy: -22 - random() * 18, life: 0.9, size: fe.burning ? 6 : 5, color: fe.burning ? (random() > 0.5 ? "#f97316" : "#facc15") : "#9ca3af", gravity: -8 });
}

// ----- drawing --------------------------------------------------------------------------------

// Draws a vehicle with zone damage tint, dents and wheels. Pure with respect to game state.
export function drawCar(ctx, b, { ghost = false } = {}) {
  const wrecked = health(b) <= 0;
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(b.h);
  if (ghost) ctx.globalAlpha = 0.5;
  ctx.fillStyle = "#0f172a";
  for (const [wx, wy] of [[0.3, -0.5], [0.3, 0.5], [-0.3, -0.5], [-0.3, 0.5]]) ctx.fillRect(b.len * wx - 5, b.wid * wy - 2.5, 10, 5);
  ctx.fillStyle = wrecked ? "#475569" : b.color;
  roundRect(ctx, -b.len / 2, -b.wid / 2, b.len, b.wid, 6);
  ctx.fill();
  const z = b.zones, hl = b.len / 2, hw = b.wid / 2;
  const tint = (x, y, w, h, amount) => {
    if (amount <= 0) return;
    ctx.fillStyle = `rgba(15,10,10,${clamp(amount / 100, 0, 1) * 0.65})`;
    ctx.fillRect(x, y, w, h);
  };
  tint(hl * 0.45, -hw, hl * 0.55, b.wid, z.front);
  tint(-hl, -hw, hl * 0.55, b.wid, z.rear);
  tint(-hl * 0.45, -hw, hl * 0.9, hw * 0.4, z.left);
  tint(-hl * 0.45, hw * 0.6, hl * 0.9, hw * 0.4, z.right);
  ctx.fillStyle = wrecked ? "#1e293b" : "#bae6fd";
  roundRect(ctx, -hl * 0.2, -hw * 0.72, hl * 0.6, b.wid * 0.72, 3);
  ctx.fill();
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  for (const d of b.dents) { ctx.beginPath(); ctx.arc(d.lx, d.ly, d.r, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
}

export function drawBox(ctx, b, fill, stroke = "#0f172a") {
  ctx.save();
  ctx.translate(b.x, b.y);
  ctx.rotate(b.h);
  ctx.fillStyle = fill;
  ctx.fillRect(-b.len / 2, -b.wid / 2, b.len, b.wid);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 2;
  ctx.strokeRect(-b.len / 2, -b.wid / 2, b.len, b.wid);
  ctx.restore();
}

export function drawBar(ctx, x, y, w, h, fraction, color, label) {
  ctx.fillStyle = "rgba(15,23,42,0.8)";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w * clamp(fraction, 0, 1), h);
  if (label) text(ctx, label, x, y - 3, { size: 11, color: "#cbd5e1" });
}

// Deterministic snapshot helpers: bodies are plain JSON already.
export const clone = (v) => JSON.parse(JSON.stringify(v));

// Immovable (or movable when mass is finite) axis-aligned scenery box centred at x,y.
export function makeBox(x, y, w, h, { kind = "wall", color = "#475569", mass = Infinity, tough = 1, heading = 0 } = {}) {
  return makeBody({ x, y, len: w, wid: h, mass, tough, color, kind, heading });
}

// Reads the standard driving controls from an input.down map.
export function driveInput(down = {}) {
  return {
    throttle: (down.up ? 1 : 0) - (down.down ? 1 : 0),
    steer: (down.right ? 1 : 0) - (down.left ? 1 : 0),
    brake: down.brake ? 1 : 0,
    handbrake: !!down.action,
    boost: !!down.boost,
  };
}

// ----- saved-state helpers ---------------------------------------------------------------------
// `saved` comes from the server and may be any JSON, so restore code copies only validated values onto fresh defaults.

export const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
export const isNum = (v) => typeof v === "number" && Number.isFinite(v);
export const r2 = (n) => Math.round(n * 100) / 100;
export const pickKey = (table, key, fallback) => (typeof key === "string" && Object.hasOwn(table, key) ? key : fallback);

// Copies finite numbers from src onto target for every key in spec ([min, max, integer?]); other keys keep their default.
export function overlay(target, src, spec) {
  if (!isObj(src)) return target;
  for (const [k, [lo, hi, int]] of Object.entries(spec)) {
    if (isNum(src[k])) target[k] = clamp(int ? Math.round(src[k]) : src[k], lo, hi);
  }
  return target;
}

// A saved result must be null or { completed: boolean, summary: string }.
export function restoreResult(v) {
  return isObj(v) && typeof v.completed === "boolean" && typeof v.summary === "string" ? { completed: v.completed, summary: v.summary.slice(0, 200) } : null;
}

// Compact body state for snapshots: rounded motion, zone damage and a few dents (cars only). Static data is rebuilt on restore.
const MAX_SAVED_DENTS = 6;
export function packBody(b) {
  const out = { x: r2(b.x), y: r2(b.y), h: r2(b.h), vx: r2(b.vx), vy: r2(b.vy), w: r2(b.w), z: ZONES.map((k) => r2(b.zones[k])) };
  if (b.kind === "car" && b.dents.length) out.d = b.dents.slice(-MAX_SAVED_DENTS).map((d) => [r2(d.lx), r2(d.ly), r2(d.r)]);
  return out;
}

// Applies a packed body onto a freshly built body, ignoring anything malformed.
export function unpackBody(body, p, { x = [-200, 1000], y = [-200, 700] } = {}) {
  if (!isObj(p)) return body;
  overlay(body, p, { x: [...x], y: [...y], vx: [-2000, 2000], vy: [-2000, 2000], w: [-60, 60] });
  if (isNum(p.h)) body.h = wrapAngle(p.h);
  if (Array.isArray(p.z) && p.z.length === ZONES.length && p.z.every(isNum)) ZONES.forEach((k, i) => { body.zones[k] = clamp(p.z[i], 0, 100); });
  body.dents = [];
  if (Array.isArray(p.d)) {
    for (const d of p.d.slice(0, 18)) {
      if (Array.isArray(d) && d.length === 3 && d.every(isNum)) body.dents.push({ lx: clamp(d[0], -body.len / 2, body.len / 2), ly: clamp(d[1], -body.wid / 2, body.wid / 2), r: clamp(d[2], 2, 8) });
    }
  }
  return body;
}
