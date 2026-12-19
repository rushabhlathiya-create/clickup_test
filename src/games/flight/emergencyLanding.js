import { clamp, text } from "../../platform/draw.js";
import { beep } from "../../platform/sound.js";
import {
  H, W, agl, bannerText, cameraFor, createFlight, createFx, createTerrain, cycleFlaps, drawAircraft, drawInstruments, drawWorld, explode, flightHud,
  aircraftId, finite, getAircraft, isObj, oneOf, readControls, sanitizeFlight, sanitizeTerrainDef, smokePuff, stepFlight, str, toScreen, toggleGear, zoomFor,
} from "./flightKit.js";

// Emergency Landing Simulator: an emergency strikes at altitude - glide to the best available airstrip or field.
export const EMERGENCIES = ["engineOut", "hydraulic", "fuelLow"];
export const EMERGENCY_TEXT = {
  engineOut: "ENGINE OUT - glide to the nearest strip",
  hydraulic: "HYDRAULIC LOSS - heavy controls, hold SPACE to crank the gear down",
  fuelLow: "FUEL CRITICAL - engine will quit soon",
};
const CRANK_TIME = 5, END_DELAY = 2.2, TIME_CAP = 420;
const SURFACES = ["runway", "ground", "water", "deck", "building"];

export function pickEmergency(setting, random) {
  return EMERGENCIES.includes(setting) ? setting : EMERGENCIES[Math.floor(random() * EMERGENCIES.length)];
}

// Layout of the landing options relative to the glide range of the aircraft.
export function planScenario(ac, settings, random) {
  const kind = ["plains", "hills", "mountains", "ocean"].includes(settings.terrain) ? settings.terrain : "plains";
  const startAlt = Math.round(kind === "mountains" ? Math.max(1500, ac.cruiseAlt * 0.9) : ac.cruiseAlt * 0.8);
  const reach = startAlt * ac.glide * 0.8;
  const jitter = () => 0.9 + random() * 0.2;
  const len = (k) => Math.round(ac.runway * k);
  const strips = [
    { name: "Field", x0: Math.round(reach * 0.35 * jitter()), x1: 0, surface: "ground", len: len(0.8) },
    { name: "Airstrip A", x0: Math.round(reach * 0.7 * jitter()), x1: 0, surface: "runway", len: len(1) },
    { name: "Airstrip B", x0: Math.round(reach * 1.5 * jitter()), x1: 0, surface: "runway", len: len(1.2) },
  ];
  for (const st of strips) st.x1 = st.x0 + st.len;
  return { terrainDef: { kind, seed: Math.floor(random() * 100000) + 1, runways: strips.map(({ x0, x1, surface, name }) => ({ x0, x1, surface, name })) }, startAlt };
}

export function initState(settings, random) {
  const ac = getAircraft(settings.aircraft);
  const emergency = pickEmergency(settings.emergency, random);
  const { terrainDef, startAlt } = planScenario(ac, settings, random);
  const f = createFlight(ac, { x: 0, y: startAlt, speed: ac.cruise * 0.9, throttle: 0.6, gearDown: false, fuelFrac: emergency === "fuelLow" ? clamp((ac.burn * 0.64 * 40) / ac.fuel, 0.02, 1) : 1 });
  if (emergency === "engineOut") { f.engine = 0; f.throttle = 0; }
  if (emergency === "hydraulic") { f.control = 0.45; f.dragMul = 1.3; f.gearOk = false; }
  return { aircraft: ac.id, f, emergency, terrainDef, time: 0, crank: 0, landing: null, outcome: null, endT: null, surface: null, result: null, alert: EMERGENCY_TEXT[emergency], alertT: 6, puffT: 0 };
}

// Landing quality (exported for tests): zone + smoothness + structure + passengers + gear.
export function scoreLanding(ac, f, landing, surface) {
  const frac = clamp(f.hp / ac.hp, 0, 1);
  if (f.crashed) return { total: 0, survivors: 0, parts: {} };
  const survivors = Math.round(ac.pax * frac);
  const zone = surface === "runway" ? 400 : surface === "ground" ? (landing?.field ? 250 : 120) : surface === "water" ? 100 : 0;
  const smooth = Math.round(250 * clamp(1 - (landing ? Math.max(0, landing.vn) : ac.maxSink) / ac.maxSink, 0, 1));
  const structure = Math.round(250 * frac);
  const passengers = Math.round(300 * (survivors / ac.pax));
  const gear = landing?.gearDown ? 100 : 0;
  return { total: zone + smooth + structure + passengers + gear, survivors, parts: { zone, smooth, structure, passengers, gear } };
}

// Distance to the nearest touchdown option ahead and whether it is inside glide range.
export function nearestOption(terrain, f, ac) {
  const range = Math.max(0, agl(f, terrain)) * ac.glide * 0.9;
  let best = null;
  for (const r of terrain.runways) {
    const d = r.x1 - 200 - f.x;
    if (d < -100) continue;
    const dist = Math.max(0, r.x0 - f.x);
    if (!best || dist < best.dist) best = { name: r.name, dist, reachable: dist <= range, x: r.x0, y: r.y };
  }
  return best;
}

// Validate a saved state (untrusted JSON); anything malformed falls back to a fresh run. The saved aircraft wins over the live setting.
export function restoreState(saved, settings, random) {
  if (!isObj(saved)) return initState(settings, random);
  const ac = getAircraft(aircraftId(saved.aircraft, settings.aircraft));
  const f = sanitizeFlight(saved.f, ac);
  const terrainDef = sanitizeTerrainDef(saved.terrainDef, ["plains", "hills", "mountains", "ocean"], { minRunways: 1 });
  const emergency = oneOf(saved.emergency, EMERGENCIES, null);
  if (!f || !terrainDef || !emergency) return initState(settings, random);
  const L = isObj(saved.landing) ? saved.landing : null;
  const R = isObj(saved.result) ? saved.result : null;
  return {
    aircraft: ac.id, f, emergency, terrainDef,
    time: finite(saved.time, 0, 0, 1e7), crank: finite(saved.crank, 0, 0, CRANK_TIME * 2),
    landing: L && Number.isFinite(L.vn) ? { vn: finite(L.vn, 0, -100, 100), speed: finite(L.speed, 0, 0, 2000), damage: finite(L.damage, 0, 0, 1e5), tilt: finite(L.tilt, 0, -10, 10), x: finite(L.x, 0, -1e7, 1e7), y: finite(L.y, 0, -1e4, 1e5), gearDown: L.gearDown === true, flaps: finite(L.flaps, 0, 0, 1), surface: oneOf(L.surface, SURFACES, "ground"), field: L.field === true } : null,
    outcome: oneOf(saved.outcome, ["landed", "crash", "timeout"], null), endT: saved.endT === null ? null : finite(saved.endT, null, 0, 60),
    surface: oneOf(saved.surface, SURFACES, null),
    result: R ? { total: finite(R.total, 0, 0, 2000), survivors: finite(R.survivors, 0, 0, 1e4), parts: {} } : null,
    alert: str(saved.alert, EMERGENCY_TEXT[emergency], 120), alertT: finite(saved.alertT, 0, 0, 60), puffT: finite(saved.puffT, 0, -10, 10),
  };
}

export function create({ settings = {}, saved, random = Math.random } = {}) {
  const s = saved ? restoreState(saved, settings, random) : initState(settings, random);
  const ac = getAircraft(s.aircraft);
  const terrain = createTerrain(s.terrainDef);
  const fx = createFx();
  const env = { terrain, wind: -3, turbulence: 0.15, seed: s.terrainDef.seed };
  const assist = settings.assist !== false;
  const game = {
    level: 1,
    over: null,
    state: s,
    get score() { return s.result ? s.result.total : 0; },
    hud() {
      const n = nearestOption(terrain, s.f, ac);
      return [...flightHud(s.f, ac), { label: "Nearest", value: n ? `${n.name} ${(n.dist / 1000).toFixed(1)} km ${n.reachable ? "(in range)" : "(too far)"}` : "none" }];
    },
    snapshot: () => JSON.parse(JSON.stringify(s)),
    update(dt, input) {
      step(s, dt, readControls(input), ac, env, random, fx, game);
      fx.update(dt);
    },
    render(ctx) { drawFrame(ctx, s, ac, terrain, fx, assist); },
  };
  return game;
}

// One simulation step (exported for tests).
export function step(s, dt, ctl, ac, env, random, fx, game) {
  if (game.over) return;
  const f = s.f;
  if (s.endT !== null) { s.endT -= dt; if (s.endT <= 0) finish(s, ac, game); return; }
  s.time += dt;
  s.alertT = Math.max(0, s.alertT - dt);
  if (ctl.extraPressed) toggleGear(f);
  if (ctl.extra2Pressed && s.emergency !== "hydraulic") cycleFlaps(f);
  if (s.emergency === "hydraulic" && !f.gearOk && ctl.action) {
    s.crank += dt;
    if (s.crank >= CRANK_TIME) { f.gearOk = true; f.gearDown = true; s.alert = "Gear locked down"; s.alertT = 3; beep(520, 0.15); }
  }
  const events = stepFlight(f, ac, dt, ctl, env);
  for (const e of events) {
    if (e.type === "touchdown") {
      s.landing = { ...e, field: env.terrain.runways.some((r) => r.surface === "ground" && e.x >= r.x0 && e.x <= r.x1) };
      beep(e.damage > 0 ? 110 : 280, 0.15, { type: "triangle" });
    } else if (e.type === "crash") { explode(fx, f.x, f.y, random, 1.3); s.outcome = "crash"; s.endT = END_DELAY; s.surface = env.terrain.surfaceAt(f.x); beep(70, 0.5, { type: "sawtooth", volume: 0.08 }); }
    else if (e.type === "stopped" && s.endT === null) { s.outcome = "landed"; s.surface = e.surface; s.endT = 1.5; }
    else if (e.type === "flameout") { s.alert = "ENGINE FLAMEOUT"; s.alertT = 3; }
  }
  s.puffT -= dt;
  if (s.puffT <= 0 && (f.engine <= 0 || f.fuel <= 0) && !f.onGround) { s.puffT = 0.12; smokePuff(fx, f.x - 25, f.y, random, "#94a3b8"); }
  if (s.endT === null && s.time > TIME_CAP) { s.outcome = "timeout"; s.endT = 0.5; s.surface = env.terrain.surfaceAt(f.x); }
  // Score what actually happened: an aircraft still airborne at the cap earns nothing.
  if (s.endT !== null) s.result = s.outcome === "timeout" && !f.onGround ? { total: 0, survivors: 0, parts: {} } : scoreLanding(ac, f, s.landing, s.surface);
}

function finish(s, ac, game) {
  const r = s.result ?? { survivors: 0, total: 0 };
  if (s.outcome === "landed") {
    const safe = s.f.hp >= ac.hp * 0.5;
    game.over = { completed: safe, summary: `${safe ? "Safe landing" : "Rough landing"} on ${s.surface}: ${r.survivors}/${ac.pax} aboard unhurt, ${r.total} points.` };
  } else if (s.outcome === "timeout") game.over = { completed: false, summary: `Time limit reached before the aircraft came to rest: ${r.total} points.` };
  else game.over = { completed: false, summary: "The aircraft crashed before reaching safety." };
}

function drawMarker(ctx, r, cam, name, reachable) {
  const p = toScreen(cam, (r.x0 + r.x1) / 2, r.y + 30);
  const color = reachable ? "#bbf7d0" : "#fecaca";
  if (p.x > 10 && p.x < W - 10) text(ctx, name, p.x, Math.min(H - 8, Math.max(30, p.y - 20)), { size: 12, align: "center", color });
}

function drawFrame(ctx, s, ac, terrain, fx, assist) {
  const f = s.f;
  const cam = cameraFor(f, terrain, zoomFor(agl(f, terrain), 0.5, 1.1));
  drawWorld(ctx, cam, terrain, { theme: s.emergency === "hydraulic" ? "dusk" : "day", t: s.time });
  const near = nearestOption(terrain, f, ac);
  for (const r of terrain.runways) drawMarker(ctx, r, cam, r.name, near && near.name === r.name && near.reachable);
  fx.draw(ctx, cam);
  if (!f.crashed) drawAircraft(ctx, f, ac, cam);
  if (assist && near && !f.crashed) {
    const a = toScreen(cam, f.x, f.y), b = toScreen(cam, near.x, near.y);
    ctx.strokeStyle = near.reachable ? "rgba(74,222,128,0.8)" : "rgba(248,113,113,0.8)";
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(clamp(b.x, 0, W), clamp(b.y, 0, H));
    ctx.stroke();
    ctx.setLineDash([]);
  }
  drawInstruments(ctx, f, ac, { agl: agl(f, terrain), extra: s.emergency === "hydraulic" && !f.gearOk ? [[`GEAR CRANK ${Math.round(Math.min(1, s.crank / CRANK_TIME) * 100)}% (hold SPACE)`, "#fbbf24"]] : [] });
  if (near) text(ctx, `${near.name}: ${(near.dist / 1000).toFixed(1)} km - ${near.reachable ? "within glide range" : "out of glide range"}`, W / 2, 22, { size: 13, align: "center", color: near.reachable ? "#bbf7d0" : "#fecaca" });
  if (s.alertT > 0) bannerText(ctx, s.alert.length > 40 ? s.alert.slice(0, 40) + "..." : s.alert, { y: 56, size: 15, color: "#fecaca" });
  if (s.endT !== null && s.outcome === "crash") bannerText(ctx, "CRASH", { y: H / 2, color: "#f87171", size: 34 });
  else if (s.endT !== null && s.result) bannerText(ctx, `Landed - ${s.result.total} pts`, { y: H / 2, color: "#bbf7d0", size: 28 });
}

export default { width: W, height: H, create };
