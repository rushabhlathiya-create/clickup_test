import { clamp, text } from "../../platform/draw.js";
import { beep } from "../../platform/sound.js";
import {
  H, W, bannerText, cameraFor, createFlight, createFx, createTerrain, cycleFlaps, drawAircraft, drawInstruments, drawWorld, explode, flightHud,
  aircraftId, finite, getAircraft, isObj, list, oneOf, readControls, sanitizeFlight, sanitizeTerrainDef, smokePuff, speedOf, stepFlight, str, toggleGear, zoomFor, agl,
} from "./flightKit.js";

// Plane Crash Simulator: systems fail mid-flight (engine fire, engine out, wing damage, control loss, jammed gear, fuel leak).
// Objective "land": put the stricken aircraft down as gently as possible to save passengers.
// Objective "destroy": steer the doomed aircraft into ground targets for points.
export const ENVIRONMENTS = {
  mountains: { kind: "mountains", startAlt: 1750, label: "Mountains" },
  ocean: { kind: "ocean", startAlt: 800, label: "Ocean" },
  city: { kind: "city", startAlt: 700, label: "City" },
};
export const FAILURE_COUNT = { mild: 2, severe: 4, catastrophic: 6 };
export const FAILURE_TYPES = ["engineFire", "engineOut", "wingDamage", "controlLoss", "gearJam", "fuelLeak"];
export const FAILURE_TEXT = {
  engineFire: "ENGINE FIRE - press SPACE to discharge extinguisher",
  engineOut: "ENGINE FAILURE - no thrust",
  wingDamage: "WING DAMAGE - lift lost",
  controlLoss: "CONTROL LOSS - pitch control degraded",
  gearJam: "LANDING GEAR JAMMED",
  fuelLeak: "FUEL LEAK",
};
export const TARGET_KINDS = { tower: { w: 22, h: 95, pts: 300 }, tank: { w: 60, h: 40, pts: 250 }, building: { w: 70, h: 70, pts: 350 }, ship: { w: 80, h: 22, pts: 200 } };
const END_DELAY = 2.4, TIME_CAP = 420, X_CAP = 24000;

// Deterministic world/target/failure plan from the seeded random.
export function planRun(settings, random) {
  const env = ENVIRONMENTS[settings.environment] ?? ENVIRONMENTS.mountains;
  const ac = getAircraft(settings.aircraft);
  const count = FAILURE_COUNT[settings.failures] ?? FAILURE_COUNT.severe;
  const pool = [...FAILURE_TYPES];
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const failures = [];
  let at = 4 + random() * 4;
  for (let i = 0; i < count; i++) { failures.push({ at: Math.round(at * 10) / 10, type: pool[i % pool.length], done: false }); at += 7 + random() * 8; }
  const seed = Math.floor(random() * 100000) + 1;
  const runwayX = 7000 + Math.floor(random() * 2500);
  const terrainDef = { kind: env.kind, seed, runways: [{ x0: runwayX, x1: runwayX + ac.runway }], platforms: [] };
  const targets = [];
  if (settings.objective === "destroy") {
    const terrain = createTerrain(terrainDef);
    const kinds = env.kind === "ocean" ? ["ship"] : ["tower", "tank", "building"];
    for (let x = 2200; x < 15000; x += 1100 + Math.floor(random() * 500)) {
      const kind = kinds[Math.floor(random() * kinds.length)];
      if (env.kind === "ocean" && terrain.surfaceAt(x) !== "water") continue;
      targets.push({ x, kind, y: terrain.floorAt(x), hit: false });
    }
  }
  return { terrainDef, failures, targets, startAlt: env.startAlt };
}

export function initState(settings, random) {
  const ac = getAircraft(settings.aircraft);
  const plan = planRun(settings, random);
  const f = createFlight(ac, { x: 0, y: plan.startAlt, speed: ac.cruise * 0.95, throttle: 0.65, gearDown: false });
  return {
    aircraft: ac.id, f, terrainDef: plan.terrainDef, failures: plan.failures, targets: plan.targets, time: 0, points: 0, landingPts: 0, hits: 0,
    extinguishers: 1, extinguishing: 0, wobble: false, biasBase: 0, alert: "", alertT: 0, endT: null, outcome: null, survivors: null, surface: null, puffT: 0, destroy: settings.objective === "destroy",
  };
}

// Apply one failure to the aircraft (exported for tests).
export function applyFailure(s, f, type) {
  switch (type) {
    case "engineFire": f.onFire = true; break;
    case "engineOut": f.engine = 0; break;
    case "wingDamage": f.liftMul = 0.72; f.dragMul = 1.25; s.biasBase = -0.1; break;
    case "controlLoss": f.control = 0.5; s.wobble = true; break;
    case "gearJam": f.gearOk = false; f.gearDown = false; break;
    case "fuelLeak": f.fuelLeak = 7; break;
    default: break;
  }
  s.alert = FAILURE_TEXT[type] ?? type;
  s.alertT = 3.5;
}

// Landing score from the final state (exported for tests).
export function scoreLanding(ac, f, surface) {
  const frac = clamp(f.hp / ac.hp, 0, 1);
  const survivors = f.crashed ? 0 : Math.round(ac.pax * frac);
  const surfaceBonus = surface === "runway" ? 300 : surface === "water" ? 150 : surface === "ground" ? 100 : 0;
  const pts = f.crashed ? 0 : Math.round((survivors / ac.pax) * 500 + frac * 200 + surfaceBonus);
  return { survivors, pts };
}

export function targetBox(t) {
  const k = TARGET_KINDS[t.kind];
  return { x0: t.x - k.w / 2, x1: t.x + k.w / 2, y0: t.y, y1: t.y + k.h };
}

const SURFACES = ["runway", "ground", "water", "deck", "building"];

// Validate a saved state (untrusted JSON); anything malformed falls back to a fresh run. The saved aircraft wins over the live setting.
export function restoreState(saved, settings, random) {
  if (!isObj(saved)) return initState(settings, random);
  const ac = getAircraft(aircraftId(saved.aircraft, settings.aircraft));
  const f = sanitizeFlight(saved.f, ac);
  const terrainDef = sanitizeTerrainDef(saved.terrainDef, Object.keys(ENVIRONMENTS));
  if (!f || !terrainDef) return initState(settings, random);
  const failures = list(saved.failures, 8, (x) => (isObj(x) && FAILURE_TYPES.includes(x.type) ? { at: finite(x.at, 0, 0, 1e4), type: x.type, done: x.done === true } : null));
  const targets = list(saved.targets, 60, (t) => (isObj(t) && Object.hasOwn(TARGET_KINDS, t.kind) && Number.isFinite(t.x) && Number.isFinite(t.y) ? { x: clamp(t.x, -1e7, 1e7), kind: t.kind, y: clamp(t.y, -1e4, 1e5), hit: t.hit === true } : null));
  const destroy = saved.destroy === true;
  return {
    aircraft: ac.id, f, terrainDef, failures, targets, time: finite(saved.time, 0, 0, 1e7), points: finite(saved.points, 0, 0, 12000), landingPts: finite(saved.landingPts, 0, 0, 12000),
    hits: Math.min(targets.filter((t) => t.hit).length, Math.round(finite(saved.hits, 0, 0, 60))), extinguishers: Math.round(finite(saved.extinguishers, 1, 0, 1)), extinguishing: finite(saved.extinguishing, 0, 0, 3),
    wobble: saved.wobble === true, biasBase: finite(saved.biasBase, 0, -1, 1), alert: str(saved.alert, ""), alertT: finite(saved.alertT, 0, 0, 60),
    endT: saved.endT === null ? null : finite(saved.endT, null, 0, 60), outcome: oneOf(saved.outcome, ["crash", "landed", "timeout"], null),
    survivors: saved.survivors === null ? null : Math.round(finite(saved.survivors, null, 0, ac.pax)), surface: oneOf(saved.surface, SURFACES, null), puffT: finite(saved.puffT, 0, -10, 10), destroy,
  };
}

export function create({ settings = {}, saved, random = Math.random } = {}) {
  const s = saved ? restoreState(saved, settings, random) : initState(settings, random);
  const ac = getAircraft(s.aircraft);
  const terrain = createTerrain(s.terrainDef);
  const fx = createFx();
  const env = { terrain, wind: 0, turbulence: 0.15, seed: s.terrainDef.seed };
  const game = {
    level: 1,
    over: null,
    state: s,
    get score() { return Math.round(s.points + s.landingPts); },
    hud: () => [...flightHud(s.f, ac), ...(s.destroy ? [{ label: "Targets", value: `${s.hits}/${s.targets.length}` }] : [{ label: "Passengers", value: s.survivors ?? ac.pax }])],
    snapshot: () => JSON.parse(JSON.stringify(s)),
    update(dt, input) {
      step(s, dt, readControls(input), ac, env, random, fx, game);
      fx.update(dt);
    },
    render(ctx) { drawFrame(ctx, s, ac, terrain, fx); },
  };
  return game;
}

// One simulation step (exported for tests).
export function step(s, dt, ctl, ac, env, random, fx, game) {
  if (game.over) return;
  const f = s.f;
  if (s.endT !== null) {
    s.endT -= dt;
    if (s.endT <= 0) finish(s, ac, game);
    return;
  }
  s.time += dt;
  s.alertT = Math.max(0, s.alertT - dt);
  for (const fl of s.failures) if (!fl.done && s.time >= fl.at) { fl.done = true; applyFailure(s, f, fl.type); beep(220, 0.25, { type: "sawtooth" }); }

  if (ctl.extraPressed) toggleGear(f);
  if (ctl.extra2Pressed) cycleFlaps(f);
  if (ctl.actionPressed && f.onFire && s.extinguishers > 0 && s.extinguishing <= 0) { s.extinguishers--; s.extinguishing = 3; s.alert = "Extinguisher discharged..."; s.alertT = 3; }
  if (s.extinguishing > 0) {
    s.extinguishing -= dt;
    if (s.extinguishing <= 0) { f.onFire = false; s.alert = "Fire out - engine lost"; s.alertT = 3; }
  }
  if (f.onFire) { f.engine = Math.max(0, f.engine - 0.25 * dt); f.hp -= 3.5 * dt; }
  f.pitchBias = s.biasBase + (s.wobble ? 0.3 * Math.sin(s.time * 1.9) * Math.sin(s.time * 0.7 + 1) : 0);

  const events = stepFlight(f, ac, dt, ctl, env);
  for (const e of events) {
    if (e.type === "touchdown") {
      beep(e.damage > 0 ? 120 : 260, 0.15, { type: "triangle" });
      if (e.damage > 0) { fx.burst(f.x, f.y, 10, { speed: 60, life: 1, size: 3, color: "#cbd5e1", grav: 60 }, random); s.alert = "HARD IMPACT"; s.alertT = 2; }
    } else if (e.type === "crash") {
      explode(fx, f.x, f.y, random, 1.4);
      beep(70, 0.5, { type: "sawtooth", volume: 0.08 });
      s.outcome = "crash"; s.endT = END_DELAY; s.surface = env.terrain.surfaceAt(f.x);
    } else if (e.type === "stopped" && s.endT === null) {
      s.outcome = "landed"; s.surface = e.surface; s.endT = 1.2;
    }
  }
  s.puffT -= dt;
  if (s.puffT <= 0 && (f.onFire || f.engine < 0.5 || f.hp < 0.5 * ac.hp)) { s.puffT = 0.06; smokePuff(fx, f.x - ac.size * 0.4 / 0.6, f.y, random, f.onFire ? "#111827" : "#6b7280"); }

  if (s.destroy && !f.crashed) checkTargets(s, f, ac, fx, random);
  if (f.crashed && s.endT === null) { s.outcome = "crash"; s.endT = END_DELAY; }
  if (s.endT === null && (s.time > TIME_CAP || f.x > X_CAP)) { s.outcome = "timeout"; s.endT = 0.5; }
  if (s.endT !== null && s.outcome === "landed" && !s.destroy) { const r = scoreLanding(ac, f, s.surface); s.survivors = r.survivors; s.landingPts = r.pts + 40 * s.failures.filter((x) => x.done).length; }
  if (s.endT !== null && s.outcome === "crash" && !s.destroy) { s.survivors = 0; s.landingPts = 0; }
}

// Fly-through hit test against ground targets (destroy mode); returns number newly destroyed.
export function checkTargets(s, f, ac, fx, random) {
  let n = 0;
  for (const t of s.targets) {
    if (t.hit) continue;
    const b = targetBox(t);
    if (f.x + 8 >= b.x0 && f.x - 8 <= b.x1 && f.y - 3 <= b.y1 && f.y + 6 >= b.y0) {
      t.hit = true; n++; s.hits++;
      const speed = speedOf(f);
      s.points += Math.round(TARGET_KINDS[t.kind].pts * clamp(0.5 + speed / 200, 0.5, 1.5));
      f.hp -= 20 + speed * 0.25;
      if (fx) explode(fx, t.x, t.y + 15, random, 1);
      beep(90, 0.3, { type: "sawtooth" });
      s.alert = `${t.kind} destroyed!`; s.alertT = 2;
    }
  }
  return n;
}

function finish(s, ac, game) {
  const done = s.failures.filter((x) => x.done).length;
  if (s.destroy) {
    game.over = { completed: s.hits >= 3, summary: `${s.hits} target${s.hits === 1 ? "" : "s"} destroyed after ${done} failure${done === 1 ? "" : "s"}.` };
  } else if (s.outcome === "landed") {
    game.over = { completed: s.survivors >= ac.pax * 0.5, summary: `Crash-landed on ${s.surface}: ${s.survivors}/${ac.pax} survived.` };
  } else if (s.outcome === "timeout") game.over = { completed: false, summary: "Flight ended without landing." };
  else game.over = { completed: false, summary: `The ${ac.label.toLowerCase()} crashed with no survivors.` };
}

function drawTarget(ctx, t, cam) {
  const b = targetBox(t);
  const x0 = W / 2 + (b.x0 - cam.x) * cam.s, x1 = W / 2 + (b.x1 - cam.x) * cam.s;
  if (x1 < -10 || x0 > W + 10) return;
  const yTop = H / 2 - (b.y1 - cam.y) * cam.s, yBot = H / 2 - (b.y0 - cam.y) * cam.s;
  ctx.fillStyle = t.hit ? "#1f2937" : { tower: "#dc2626", tank: "#ca8a04", building: "#475569", ship: "#334155" }[t.kind];
  ctx.fillRect(x0, t.hit ? yBot - 5 : yTop, x1 - x0, t.hit ? 5 : yBot - yTop);
  if (!t.hit) {
    ctx.strokeStyle = "#fde047";
    ctx.beginPath();
    ctx.arc((x0 + x1) / 2, yTop - 10, 6, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function pill(ctx, label, x, y, state) {
  ctx.fillStyle = { ok: "#166534", warn: "#a16207", bad: "#991b1b" }[state];
  ctx.fillRect(x, y, 74, 18);
  text(ctx, label, x + 37, y + 13, { size: 11, align: "center" });
}

function drawFrame(ctx, s, ac, terrain, fx) {
  const f = s.f;
  const cam = cameraFor(f, terrain, zoomFor(agl(f, terrain)));
  const env = s.terrainDef.kind;
  drawWorld(ctx, cam, terrain, { theme: env === "mountains" ? "dusk" : "day", t: s.time });
  for (const t of s.targets) drawTarget(ctx, t, cam);
  fx.draw(ctx, cam);
  if (!f.crashed) drawAircraft(ctx, f, ac, cam);
  drawInstruments(ctx, f, ac, { agl: agl(f, terrain) });
  pill(ctx, f.onFire ? "ENG FIRE" : f.engine <= 0 ? "ENG OUT" : f.engine < 1 ? "ENG LOW" : "ENGINE", W - 84, 10, f.onFire || f.engine <= 0 ? "bad" : f.engine < 1 ? "warn" : "ok");
  pill(ctx, "WINGS", W - 84, 32, f.liftMul < 1 ? "bad" : "ok");
  pill(ctx, "CONTROLS", W - 84, 54, f.control < 1 ? "bad" : "ok");
  pill(ctx, f.gearOk ? "GEAR" : "GEAR JAM", W - 84, 76, f.gearOk ? "ok" : "bad");
  if (f.onFire && s.extinguishers > 0) text(ctx, "SPACE: extinguisher", W - 84, 108, { size: 11, color: "#fbbf24" });
  const rw = terrain.runways[0];
  if (!s.destroy && rw && f.x < rw.x0) text(ctx, `Runway ${Math.max(0, Math.round((rw.x0 - f.x) / 100) / 10)} km ahead`, W / 2, 24, { size: 13, color: "#f8fafc", align: "center" });
  if (s.alertT > 0) bannerText(ctx, s.alert, { y: 70, color: "#fecaca", size: 17 });
  if (s.endT !== null && s.outcome === "crash") bannerText(ctx, "CRASH", { y: H / 2, color: "#f87171", size: 34 });
}

export default { width: W, height: H, create };
