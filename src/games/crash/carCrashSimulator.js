import { clamp, createParticles, text } from "../../platform/draw.js";
import { beep } from "../../platform/sound.js";
import {
  applyDamage, boundsRect, collideBodies, crashFx, createCar, cruise, damageFx, drawBar, drawBox, drawCar, driveCar,
  driveInput, health, isNum, isObj, makeBox, overlay, packBody, pickKey, r2, restoreResult, stepFree, toKmh, unpackBody, VEHICLES, vehicleFor,
} from "./crashKit.js";

// Car Crash Simulator: realistic top-down driving in a crash environment, complete three challenges
// (cause pile-ups, hit targets at speed, deal damage) before time runs out or your car is wrecked.
export const W = 800;
export const H = 480;
export const TIME_LIMIT = 150;
export const CHALLENGE_BONUS = 400;
const IMPACT_COOLDOWN = 0.3;
const MAX_IMPACT_POINTS = 40;
const DIFFICULTY = { easy: 0.7, normal: 1, hard: 1.35 };
const NPC_COLORS = ["#e2e8f0", "#facc15", "#f472b6", "#2dd4bf", "#fb923c", "#a3e635", "#94a3b8", "#c084fc"];

const barrel = (x, y) => makeBox(x, y, 14, 14, { kind: "target", color: "#f97316", mass: 3, tough: 0.6 });
const npc = (type, x, y, heading, speed, i) => {
  const c = createCar(type, x, y, heading, { color: NPC_COLORS[i % NPC_COLORS.length] });
  c.cruise = speed;
  c.vx = Math.cos(heading) * speed;
  c.vy = Math.sin(heading) * speed;
  return c;
};

// Each environment returns scenery, traffic, props and where the player starts.
export const ENVIRONMENTS = {
  intersection: {
    label: "City intersection",
    build() {
      const blocks = [[165, 90, 330, 180], [635, 90, 330, 180], [165, 390, 330, 180], [635, 390, 330, 180]];
      return {
        start: { x: 120, y: 265, heading: 0 },
        obstacles: blocks.map(([x, y, w, h]) => makeBox(x, y, w - 20, h - 20, { kind: "building", color: "#334155" })),
        props: [barrel(342, 192), barrel(458, 288), barrel(342, 288), barrel(458, 192)],
        npcs: [npc("sedan", 700, 215, Math.PI, 110, 0), npc("suv", 560, 215, Math.PI, 95, 1), npc("sports", 100, 215, 0, 125, 2),
          npc("pickup", 300, 265, 0, 100, 3), npc("sedan", 372, 40, Math.PI / 2, 105, 4), npc("sports", 372, 400, Math.PI / 2, 120, 5),
          npc("suv", 428, 440, -Math.PI / 2, 100, 6), npc("sedan", 428, 90, -Math.PI / 2, 90, 7)],
        base: { pileup: 2, speed: 70, damage: 110 },
      };
    },
    drawScene(ctx) {
      ctx.fillStyle = "#1e293b"; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#374151"; ctx.fillRect(0, 190, W, 100); ctx.fillRect(340, 0, 120, H);
      ctx.fillStyle = "#e5e7eb";
      for (let x = 0; x < W; x += 50) if (x < 330 || x > 460) ctx.fillRect(x, 238, 28, 4);
      for (let y = 0; y < H; y += 50) if (y < 180 || y > 290) ctx.fillRect(398, y, 4, 28);
    },
  },
  highway: {
    label: "Highway pile-up",
    build() {
      const lanes = [140, 205, 270, 335];
      return {
        start: { x: 80, y: 335, heading: 0 },
        obstacles: [makeBox(400, 28, 820, 36, { kind: "barrier", color: "#94a3b8" }), makeBox(400, 452, 820, 36, { kind: "barrier", color: "#94a3b8" })],
        props: [barrel(560, 410), barrel(600, 412), barrel(640, 408), barrel(300, 90)],
        npcs: [npc("sedan", 300, lanes[0], 0, 150, 0), npc("suv", 520, lanes[0], 0, 120, 1), npc("sports", 180, lanes[1], 0, 170, 2),
          npc("pickup", 420, lanes[1], 0, 110, 3), npc("sedan", 650, lanes[2], 0, 140, 4), npc("truck", 260, lanes[2], 0, 90, 5),
          npc("sports", 500, lanes[3], 0, 160, 6)],
        base: { pileup: 3, speed: 90, damage: 160 },
      };
    },
    drawScene(ctx) {
      ctx.fillStyle = "#1f3b2d"; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#2b2f3a"; ctx.fillRect(0, 50, W, 360);
      ctx.fillStyle = "#374151"; ctx.fillRect(0, 380, W, 30);
      ctx.fillStyle = "#cbd5e1";
      for (const y of [172, 237, 302]) for (let x = 0; x < W; x += 60) ctx.fillRect(x, y - 2, 34, 4);
    },
  },
  industrial: {
    label: "Industrial yard",
    build() {
      const container = (x, y, w, h, color) => makeBox(x, y, w, h, { kind: "container", color });
      return {
        start: { x: 90, y: 400, heading: -Math.PI / 4 },
        obstacles: [container(200, 130, 140, 40, "#b45309"), container(580, 110, 140, 40, "#0369a1"), container(400, 240, 40, 120, "#15803d"),
          container(660, 330, 120, 40, "#b91c1c"), container(130, 260, 40, 100, "#6d28d9")],
        props: [barrel(300, 400), barrel(330, 410), barrel(520, 400), barrel(700, 220), barrel(250, 60)],
        npcs: [npc("pickup", 520, 330, 0, 0, 0), npc("truck", 330, 330, 0, 0, 1), npc("suv", 700, 440, Math.PI, 0, 2),
          npc("sedan", 120, 60, 0, 80, 3), npc("pickup", 500, 190, Math.PI, 70, 4), npc("sedan", 250, 200, 0, 0, 5)],
        base: { pileup: 2, speed: 60, damage: 100 },
      };
    },
    drawScene(ctx) {
      ctx.fillStyle = "#3f3f46"; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#52525b"; ctx.fillRect(40, 30, 720, 420);
      ctx.fillStyle = "#eab308";
      for (let x = 60; x < 740; x += 40) ctx.fillRect(x, 300, 20, 3);
    },
  },
};
export const environmentOptions = Object.entries(ENVIRONMENTS).map(([value, e]) => ({ value, label: e.label }));

// The target-speed goal is capped at 70% of the chosen vehicle's top speed (boost is disabled here) so it is always reachable.
export function makeChallenges(base, difficulty = "normal", vehicle = "sedan") {
  const f = DIFFICULTY[difficulty] ?? 1;
  const list = [
    { type: "pileup", goal: Math.max(1, Math.round(base.pileup * f)), label: "Cars colliding with each other" },
    { type: "target", goal: Math.max(1, Math.round(Math.min(base.speed * f, 0.7 * toKmh(vehicleFor(vehicle).top)))), label: "Hit a target at km/h" },
    { type: "damage", goal: Math.round(base.damage * f), label: "Total damage dealt" },
  ];
  return list.map((c) => ({ ...c, progress: 0, done: false }));
}

// Compact save: dynamic body data only. Scenery, obstacles and challenge goals are rebuilt from the saved keys.
export function packState(s) {
  return {
    env: s.env, vehicle: s.vehicle, difficulty: s.difficulty, time: r2(s.time), impactScore: s.impactScore, bonus: s.bonus, cooldown: r2(s.cooldown),
    damageDealt: r2(s.damageDealt), crashes: s.crashes, result: s.result, pairs: Object.keys(s.pairs),
    player: packBody(s.player), npcs: s.npcs.map(packBody),
    props: s.props.map((p) => ({ ...packBody(p), st: p.struckAt === undefined ? undefined : r2(p.struckAt) })),
    challenges: s.challenges.map((c) => [r2(c.progress), c.done ? 1 : 0]),
  };
}

const SCREEN_BOX = { x: [-80, W + 80], y: [-80, H + 80] };

export function restoreState(saved, settings) {
  const envKey = isObj(saved) ? pickKey(ENVIRONMENTS, saved.env, "intersection") : pickKey(ENVIRONMENTS, settings.environment, "intersection");
  const live = isObj(saved) ? { vehicle: saved.vehicle, difficulty: saved.difficulty } : settings;
  const s = newState({ ...settings, ...live, vehicle: pickKey(VEHICLES, live.vehicle, "sedan"), difficulty: pickKey(DIFFICULTY, live.difficulty, "normal") }, ENVIRONMENTS[envKey]);
  s.env = envKey;
  if (!isObj(saved)) return s;
  unpackBody(s.player, saved.player, SCREEN_BOX);
  const bodies = (list, fresh) => { if (Array.isArray(list) && list.length === fresh.length) fresh.forEach((b, i) => unpackBody(b, list[i], SCREEN_BOX)); };
  bodies(saved.npcs, s.npcs);
  bodies(saved.props, s.props);
  if (Array.isArray(saved.props) && saved.props.length === s.props.length) s.props.forEach((p, i) => { if (isNum(saved.props[i]?.st)) p.struckAt = Math.max(0, Math.min(1000, saved.props[i].st)); });
  overlay(s, saved, { time: [0, TIME_LIMIT * 2], impactScore: [0, 1e6, true], bonus: [0, 1e6, true], cooldown: [0, IMPACT_COOLDOWN], damageDealt: [0, 1e6], crashes: [0, 1e6, true] });
  if (Array.isArray(saved.pairs)) {
    for (const k of saved.pairs.slice(0, 200)) if (typeof k === "string" && /^\d{1,2}-\d{1,2}$/.test(k)) s.pairs[k] = true;
  }
  if (Array.isArray(saved.challenges)) {
    s.challenges.forEach((c, i) => {
      const p = saved.challenges[i];
      if (Array.isArray(p) && isNum(p[0])) { c.progress = Math.max(0, Math.min(1e6, p[0])); c.done = p[1] === 1; }
    });
  }
  s.result = restoreResult(saved.result);
  return s;
}

export function create({ settings = {}, saved, random = Math.random } = {}) {
  const s = restoreState(saved, settings);
  const env = ENVIRONMENTS[s.env];
  const particles = createParticles(260);
  const game = {
    level: 1,
    over: s.result ?? null,
    get score() { return s.impactScore + s.bonus; },
    state: s,
    hud: () => [
      { label: "Speed", value: `${Math.round(toKmh(Math.hypot(s.player.vx, s.player.vy)))} km/h` },
      { label: "Car", value: `${Math.round(health(s.player))}%` },
      { label: "Time", value: `${Math.max(0, Math.ceil(TIME_LIMIT - s.time))}s` },
    ],
    snapshot: () => packState(s),
    update(dt, input) {
      if (game.over) return;
      const events = step(s, dt, { ...driveInput(input.down), boost: false });
      for (const e of events) {
        crashFx(particles, e.point, e.speed, random);
        if (e.speed > 60) beep(70 + Math.min(e.speed, 300) * 0.3, 0.12, { type: "sawtooth" });
      }
      for (const b of [s.player, ...s.npcs]) damageFx(particles, b, dt, random);
      particles.update(dt);
      game.over = s.result;
    },
    render(ctx) { drawFrame(ctx, s, env, particles); },
  };
  return game;
}

export function newState(settings, env) {
  const built = env.build();
  const v = vehicleFor(settings.vehicle);
  const player = createCar(settings.vehicle, built.start.x, built.start.y, built.start.heading, { color: v.color });
  player.isPlayer = true;
  return {
    player, npcs: built.npcs, props: built.props, obstacles: built.obstacles,
    challenges: makeChallenges(built.base, settings.difficulty, settings.vehicle),
    env: Object.keys(ENVIRONMENTS).find((k) => ENVIRONMENTS[k] === env), vehicle: pickKey(VEHICLES, settings.vehicle, "sedan"), difficulty: pickKey(DIFFICULTY, settings.difficulty, "normal"),
    time: 0, impactScore: 0, bonus: 0, cooldown: 0, pairs: {}, damageDealt: 0, crashes: 0, result: null,
  };
}

const isCruising = (n) => n.cruise > 0 && health(n) > 35;
const keyOf = (i, j) => `${i}-${j}`;

// One physics + rules step. Returns the impacts that happened (for effects).
export function step(s, dt, ctrl) {
  if (s.result) return [];
  s.time += dt;
  s.cooldown = Math.max(0, s.cooldown - dt);
  driveCar(s.player, dt, ctrl);
  const bounds = { x: 0, y: 0, w: W, h: H };
  for (const n of s.npcs) {
    if (isCruising(n)) {
      cruise(n, dt, n.cruise);
      if (n.x < -70) n.x = W + 70; else if (n.x > W + 70) n.x = -70;
      if (n.y < -70) n.y = H + 70; else if (n.y > H + 70) n.y = -70;
    } else stepFree(n, dt);
  }
  for (const p of s.props) stepFree(p, dt, 2.2, 3);

  const events = [];
  const movers = [s.player, ...s.npcs, ...s.props];
  const record = (hit, a, b, ai, bi) => {
    if (!hit || hit.speed < 20) return;
    events.push({ point: hit.point, speed: hit.speed });
    const dmgA = a.kind === "car" ? applyDamage(a, hit.point, hit.speed, b.mass) : { total: 0 };
    const dmgB = b.kind === "car" ? applyDamage(b, hit.point, hit.speed, a.mass) : { total: 0 };
    const other = a === s.player ? b : b === s.player ? a : null;
    if (other?.kind === "car") s.damageDealt += a === s.player ? dmgB.total : dmgA.total;
    if (a === s.player || b === s.player) s.crashes++;
    if (a.kind === "car" && b.kind === "car" && a !== s.player && b !== s.player && hit.speed > 45) s.pairs[keyOf(Math.min(ai, bi), Math.max(ai, bi))] = true;
    const target = a.kind === "target" ? a : b.kind === "target" ? b : null;
    if (target && (a === s.player || b === s.player)) target.struckAt = Math.max(target.struckAt ?? 0, toKmh(hit.speed));
    if (s.cooldown <= 0 && (a === s.player || b === s.player)) {
      s.impactScore += Math.round(clamp(toKmh(hit.speed) * 0.5, 1, MAX_IMPACT_POINTS));
      s.cooldown = IMPACT_COOLDOWN;
    }
  };
  for (let i = 0; i < movers.length; i++) {
    for (let j = i + 1; j < movers.length; j++) record(collideBodies(movers[i], movers[j]), movers[i], movers[j], i, j);
    for (const o of s.obstacles) record(collideBodies(movers[i], o), movers[i], o, i, -1);
    if (i === 0) {
      const wall = boundsRect(s.player, bounds);
      if (wall && wall.speed > 25) {
        events.push({ point: wall.point, speed: wall.speed });
        applyDamage(s.player, wall.point, wall.speed, Infinity, { scale: 0.6 });
      }
    } else if (!isCruising(movers[i])) boundsRect(movers[i], bounds, 0.4); // cruising traffic wraps around instead
  }
  updateChallenges(s);
  if (health(s.player) <= 0) s.result = { completed: false, summary: `Your car was wrecked. ${doneCount(s)}/${s.challenges.length} challenges done.` };
  else if (s.challenges.every((c) => c.done)) s.result = { completed: true, summary: `All challenges complete in ${Math.round(s.time)}s!` };
  else if (s.time >= TIME_LIMIT) s.result = { completed: false, summary: `Time up. ${doneCount(s)}/${s.challenges.length} challenges done.` };
  return events;
}

const doneCount = (s) => s.challenges.filter((c) => c.done).length;

export function updateChallenges(s) {
  const pileups = Object.keys(s.pairs).length;
  const bestTarget = Math.max(0, ...s.props.filter((p) => p.kind === "target").map((p) => p.struckAt ?? 0));
  for (const c of s.challenges) {
    if (c.done) continue;
    c.progress = c.type === "pileup" ? pileups : c.type === "target" ? Math.round(bestTarget) : Math.round(s.damageDealt);
    if (c.progress >= c.goal) { c.done = true; s.bonus += CHALLENGE_BONUS; }
  }
}

function drawFrame(ctx, s, env, particles) {
  env.drawScene(ctx);
  for (const o of s.obstacles) drawBox(ctx, o, o.color);
  for (const p of s.props) drawBox(ctx, p, p.color, "#7c2d12");
  for (const n of s.npcs) drawCar(ctx, n);
  drawCar(ctx, s.player);
  particles.draw(ctx);
  ctx.fillStyle = "rgba(2,6,23,0.7)";
  ctx.fillRect(8, 8, 270, 84);
  s.challenges.forEach((c, i) => {
    const label = c.type === "pileup" ? `Pile-ups ${c.progress}/${c.goal}` : c.type === "target" ? `Target hit ${c.progress}/${c.goal} km/h` : `Damage ${c.progress}/${c.goal}`;
    text(ctx, `${c.done ? "[x]" : "[ ]"} ${label}`, 16, 30 + i * 22, { size: 14, color: c.done ? "#4ade80" : "#e2e8f0" });
  });
  drawBar(ctx, W - 168, 28, 150, 10, health(s.player) / 100, "#22c55e", "Vehicle integrity");
}

export default { width: W, height: H, create };
