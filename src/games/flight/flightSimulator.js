import { clamp, text } from "../../platform/draw.js";
import { beep } from "../../platform/sound.js";
import {
  H, W, agl, bannerText, cameraFor, createFlight, createFx, createTerrain, cycleFlaps, drawAircraft, drawInstruments, drawWorld, explode, flightHud,
  aircraftId, finite, getAircraft, getWeather, isObj, knots, list, oneOf, readControls, sanitizeFlight, sanitizeTerrainDef, stepFlight, str, toScreen, toggleGear, zoomFor, WEATHER,
} from "./flightKit.js";

// Flight Simulator: take off, fly gates (altitude + speed windows), manage fuel, then land on the destination runway.
export const ROUTES = { short: 4, medium: 6, long: 9 };
const RING_R = 70, TIME_CAP = 900, END_DELAY = 2.2;

export function planRoute(ac, count, random) {
  const spacing = ac.cruise * 14;
  const wps = [];
  for (let i = 0; i < count; i++) {
    const frac = i === 0 ? 0.35 : 0.45 + random() * 0.55;
    wps.push({ x: Math.round(ac.runway + spacing * (i + 0.8)), y: Math.round(ac.cruiseAlt * frac), r: RING_R, lo: Math.round(ac.cruise * 0.7), hi: Math.round(ac.cruise * 1.3), status: 0 });
  }
  const destX = Math.round(wps[count - 1].x + spacing);
  return { wps, destX };
}

export function initState(settings, random) {
  const ac = getAircraft(settings.aircraft);
  const { wps, destX } = planRoute(ac, ROUTES[settings.route] ?? ROUTES.medium, random);
  const terrainDef = { kind: "hills", seed: Math.floor(random() * 100000) + 1, runways: [{ x0: 0, x1: ac.runway }, { x0: destX, x1: destX + ac.runway }] };
  const f = createFlight(ac, { x: 40, y: ac.gear, onGround: true, gearDown: true, fuelFrac: settings.fuel === "limited" ? 0.55 : 1 });
  return { aircraft: ac.id, weather: Object.hasOwn(WEATHER, settings.weather) ? settings.weather : "clear", f, terrainDef, wps, destX, time: 0, points: 0, bonus: 0, tookOff: false, prevX: f.x, endT: null, outcome: null, landing: null, alert: "", alertT: 0 };
}

// Score a ring pass: gate 60, altitude accuracy up to 60, speed window 30.
export function ringScore(wp, y, speed) {
  if (Math.abs(y - wp.y) > wp.r) return 0;
  return Math.round(60 + 60 * (1 - Math.abs(y - wp.y) / wp.r) + (speed >= wp.lo && speed <= wp.hi ? 30 : 0));
}

export const landingScore = (ac, vn, hp) => Math.round(300 * clamp(hp / ac.hp, 0, 1) + 150 * clamp(1 - vn / ac.maxSink, 0, 1));
export const nextWaypoint = (s) => s.wps.find((w) => w.status === 0) ?? null;

// Validate a saved state (untrusted JSON); anything malformed falls back to a fresh run. Saved aircraft/weather win over live settings.
export function restoreState(saved, settings, random) {
  if (!isObj(saved)) return initState(settings, random);
  const ac = getAircraft(aircraftId(saved.aircraft, settings.aircraft));
  const f = sanitizeFlight(saved.f, ac);
  const terrainDef = sanitizeTerrainDef(saved.terrainDef, ["hills"], { minRunways: 2 });
  const wps = list(saved.wps, 12, (w) => (isObj(w) && Number.isFinite(w.x) && Number.isFinite(w.y)
    ? { x: clamp(w.x, -1e7, 1e7), y: clamp(w.y, -1e4, 1e5), r: finite(w.r, RING_R, 10, 500), lo: finite(w.lo, 0, 0, 1000), hi: finite(w.hi, 1000, 0, 1000), status: oneOf(w.status, [0, 1, 2], 0) } : null));
  if (!f || !terrainDef || !wps.length || !Number.isFinite(saved.destX)) return initState(settings, random);
  const L = isObj(saved.landing) ? saved.landing : null;
  return {
    aircraft: ac.id, weather: Object.hasOwn(WEATHER, saved.weather) ? saved.weather : Object.hasOwn(WEATHER, settings.weather) ? settings.weather : "clear",
    f, terrainDef, wps, destX: clamp(saved.destX, -1e7, 1e7), time: finite(saved.time, 0, 0, 1e7), points: finite(saved.points, 0, 0, 4000), bonus: finite(saved.bonus, 0, 0, 4000),
    tookOff: saved.tookOff === true, prevX: finite(saved.prevX, f.x, -1e7, 1e7), endT: saved.endT === null ? null : finite(saved.endT, null, 0, 60), outcome: oneOf(saved.outcome, ["crash", "landed", "timeout"], null),
    landing: L && Number.isFinite(L.vn) ? { vn: finite(L.vn, 0, -100, 100) } : null, onDest: saved.onDest === true, alert: str(saved.alert, ""), alertT: finite(saved.alertT, 0, 0, 60),
  };
}

export function create({ settings = {}, saved, random = Math.random } = {}) {
  const s = saved ? restoreState(saved, settings, random) : initState(settings, random);
  const ac = getAircraft(s.aircraft);
  const weather = getWeather(s.weather);
  const terrain = createTerrain(s.terrainDef);
  const fx = createFx();
  const env = { terrain, wind: weather.wind, turbulence: weather.turbulence, seed: s.terrainDef.seed };
  const game = {
    over: null,
    state: s,
    get level() { return s.wps.filter((w) => w.status).length + 1; },
    get score() { return Math.round(s.points + s.bonus); },
    hud() {
      const n = nextWaypoint(s);
      return [...flightHud(s.f, ac), { label: "Next gate", value: n ? `${Math.max(0, ((n.x - s.f.x) / 1000)).toFixed(1)} km @ ${n.y} m` : "Runway" }, { label: "Gates", value: `${s.wps.filter((w) => w.status === 1).length}/${s.wps.length}` }];
    },
    snapshot: () => JSON.parse(JSON.stringify(s)),
    update(dt, input) {
      step(s, dt, readControls(input), ac, env, random, fx, game, settings);
      fx.update(dt);
    },
    render(ctx) { drawFrame(ctx, s, ac, terrain, env, fx, weather); },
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
  if (ctl.extra2Pressed) cycleFlaps(f);
  s.prevX = f.x;
  const events = stepFlight(f, ac, dt, ctl, env);

  if (!f.onGround && !s.tookOff && agl(f, env.terrain) > 15) { s.tookOff = true; s.bonus += 100; s.alert = "Airborne! +100"; s.alertT = 2; beep(660, 0.1); }
  for (const w of s.wps) {
    if (w.status === 0 && s.prevX < w.x && f.x >= w.x) {
      const pts = ringScore(w, f.y, Math.hypot(f.vx, f.vy));
      w.status = pts > 0 ? 1 : 2;
      s.points += pts;
      s.alert = pts > 0 ? `Gate cleared +${pts}` : "Gate missed";
      s.alertT = 2;
      beep(pts > 0 ? 880 : 180, 0.12);
    }
  }
  for (const e of events) {
    if (e.type === "touchdown") s.landing = e;
    else if (e.type === "crash") { explode(fx, f.x, f.y, random, 1.3); s.outcome = "crash"; s.endT = END_DELAY; beep(70, 0.5, { type: "sawtooth", volume: 0.08 }); }
    else if (e.type === "stopped" && s.tookOff && s.endT === null) { s.outcome = "landed"; s.endT = 1.5; settleLanding(s, ac, env.terrain); }
    else if (e.type === "flameout") { s.alert = "OUT OF FUEL - glide to a runway"; s.alertT = 4; }
  }
  if (s.endT === null && s.time > TIME_CAP) { s.outcome = "timeout"; s.endT = 0.5; }
}

// Landing bookkeeping: score only when the aircraft stops on the destination runway after a sane touchdown.
export function settleLanding(s, ac, terrain) {
  const f = s.f;
  const dest = terrain.runways[1];
  s.onDest = f.x >= dest.x0 && f.x <= dest.x1;
  if (s.onDest) {
    s.bonus += landingScore(ac, s.landing ? Math.max(0, s.landing.vn) : ac.maxSink, f.hp) + Math.round(150 * (f.fuel / ac.fuel));
    s.alert = "Landed at destination!";
  } else { s.alert = "Landed away from the destination"; }
  s.alertT = 3;
}

function finish(s, ac, game) {
  const passed = s.wps.filter((w) => w.status === 1).length;
  const need = Math.ceil(s.wps.length * 0.6);
  if (s.outcome === "landed" && s.onDest && passed >= need) game.over = { completed: true, summary: `Flight complete: ${passed}/${s.wps.length} gates and a safe landing.` };
  else if (s.outcome === "landed" && s.onDest) game.over = { completed: false, summary: `Landed, but only ${passed}/${s.wps.length} gates were cleared (need ${need}).` };
  else if (s.outcome === "landed") game.over = { completed: false, summary: "Landed away from the destination runway." };
  else if (s.outcome === "timeout") game.over = { completed: false, summary: "Flight time limit reached." };
  else game.over = { completed: false, summary: `Crashed after ${passed} gate${passed === 1 ? "" : "s"}.` };
}

function drawGate(ctx, w, cam, next) {
  const top = toScreen(cam, w.x, w.y + w.r), bot = toScreen(cam, w.x, w.y - w.r);
  if (top.x < -20 || top.x > W + 20) return;
  const color = w.status === 1 ? "#4ade80" : w.status === 2 ? "#f87171" : next ? "#fde047" : "#e2e8f0";
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.setLineDash(w.status ? [] : [6, 5]);
  ctx.beginPath();
  ctx.ellipse(top.x, (top.y + bot.y) / 2, 9, (bot.y - top.y) / 2, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineWidth = 1;
}

function drawFrame(ctx, s, ac, terrain, env, fx, weather) {
  const f = s.f;
  const cam = cameraFor(f, terrain, zoomFor(agl(f, terrain)));
  drawWorld(ctx, cam, terrain, { theme: weather.theme, t: s.time });
  const next = nextWaypoint(s);
  for (const w of s.wps) drawGate(ctx, w, cam, w === next);
  fx.draw(ctx, cam);
  if (!f.crashed) drawAircraft(ctx, f, ac, cam);
  drawInstruments(ctx, f, ac, { agl: agl(f, terrain) });
  const target = next
    ? `Gate: ${((next.x - f.x) / 1000).toFixed(1)} km, ${next.y} m, ${Math.round(knots(next.lo))}-${Math.round(knots(next.hi))} kt`
    : `Runway: ${Math.max(0, (s.destX - f.x) / 1000).toFixed(1)} km`;
  text(ctx, target, W / 2, 22, { size: 14, align: "center", color: "#f8fafc" });
  if (next) { const dy = next.y - f.y; text(ctx, dy > 40 ? "climb" : dy < -40 ? "descend" : "on altitude", W / 2, 40, { size: 12, align: "center", color: "#fde047" }); }
  const headwind = -env.wind;
  if (weather.wind || weather.turbulence) text(ctx, `Wind ${Math.abs(headwind)} m/s ${headwind >= 0 ? "head" : "tail"}${weather.turbulence > 0.5 ? ", turbulence" : ""}`, W - 10, 22, { size: 12, align: "right", color: "#e2e8f0" });
  if (!next && !f.onGround && !f.gearDown && agl(f, terrain) < 400) text(ctx, "Lower landing gear (E)", W / 2, 58, { size: 14, align: "center", color: "#fbbf24" });
  if (s.alertT > 0) bannerText(ctx, s.alert, { y: 90, size: 18, color: "#e0f2fe" });
  if (s.endT !== null && s.outcome === "crash") bannerText(ctx, "CRASH", { y: H / 2, color: "#f87171", size: 34 });
}

export default { width: W, height: H, create };
