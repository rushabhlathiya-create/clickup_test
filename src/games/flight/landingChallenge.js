import { clamp, text } from "../../platform/draw.js";
import { beep } from "../../platform/sound.js";
import {
  H, W, agl, bannerText, cameraFor, createFlight, createFx, createTerrain, cycleFlaps, drawAircraft, drawInstruments, drawWorld, explode, flightHud,
  aircraftId, finite, getAircraft, getWeather, isObj, list, oneOf, readControls, sanitizeFlight, sanitizeTerrainDef, str, stepFlight, toScreen, toggleGear, zoomFor, WEATHER,
} from "./flightKit.js";

// Aircraft Landing Challenge: fly the 3 degree glide slope, flare and land on a runway or an arrested carrier deck.
// Each round is harder (stronger wind, bigger approach error, shorter runway); touchdown accuracy, sink rate and attitude score.
export const GLIDE_TAN = Math.tan((3 * Math.PI) / 180);
export const DECK_LEN = 330, DECK_Y = 20, WIRES = { from: 50, to: 150, aim: 100 };
export const MAX_LIVES = 3;
const APP_THROTTLE = { light: 0.59, airliner: 0.26, fighter: 0.38, cargo: 0.48, glider: 0.09 };
const RESULT_PAUSE = 2.4;
const PHASES = ["approach", "rollout", "result", "fail"];
const VENUES = ["runway", "carrier", "mixed"];

export const venueFor = (setting, round) => (setting === "carrier" ? "carrier" : setting === "mixed" ? (round % 2 === 0 ? "carrier" : "runway") : "runway");
export const approachDistance = (ac) => Math.max(2200, Math.round(ac.vApp * 40));
export const runwayLength = (ac, round) => Math.round(ac.runway * Math.max(0.6, 1.1 - 0.07 * (round - 1)));

// Wind and turbulence for a round: the weather setting scaled by the round number.
export function roundWeather(weatherId, round, venue) {
  const w = getWeather(weatherId);
  return {
    wind: w.wind * (0.7 + 0.12 * round) - 2 - (venue === "carrier" ? 14 : 0),
    turbulence: clamp(w.turbulence * (0.7 + 0.1 * round) + 0.04 * round, 0, 1.2),
  };
}

export function roundLayout(ac, settings, round, random) {
  const venue = venueFor(settings.venue, round);
  const x0 = approachDistance(ac);
  const seed = Math.floor(random() * 100000) + 1;
  if (venue === "carrier") {
    return { venue, seed, x0, x1: x0 + DECK_LEN, y0: DECK_Y, aim: x0 + WIRES.aim, terrainDef: { kind: "sea", seed, runways: [], platforms: [{ x0, x1: x0 + DECK_LEN, y: DECK_Y, surface: "deck" }] } };
  }
  const x1 = x0 + runwayLength(ac, round);
  const terrainDef = { kind: "flat", seed, runways: [{ x0, x1, y: 4 }], platforms: [] };
  return { venue, seed, x0, x1, y0: 4, aim: x0 + Math.min(250, (x1 - x0) * 0.25), terrainDef };
}

export const glideSlopeAlt = (layout, x) => layout.y0 + (layout.aim - x) * GLIDE_TAN;

export function startRound(s, settings, ac, random) {
  const layout = roundLayout(ac, settings, s.round, random);
  const err = (8 + 4 * s.round) * (random() * 2 - 1);
  const wx = roundWeather(settings.weather, s.round, layout.venue);
  s.layout = layout;
  s.terrainDef = layout.terrainDef;
  s.wind = wx.wind;
  s.turbulence = wx.turbulence;
  s.f = createFlight(ac, { x: 0, y: glideSlopeAlt(layout, 0) + err, speed: Math.max(10, ac.vApp * 1.05 + wx.wind), pitch: -0.04, throttle: APP_THROTTLE[ac.id] ?? 0.3, gearDown: true });
  s.f.flapsTarget = 0.5; s.f.flaps = 0.5;
  s.phase = "approach";
  s.touch = null; s.arrested = false; s.pause = 0; s.failReason = null; s.breakdown = null; s.t = 0;
}

export function initState(settings, random) {
  const ac = getAircraft(settings.aircraft);
  // Aircraft / weather / venue / rounds are part of the run: a restored run keeps them whatever the live settings say.
  const s = {
    aircraft: ac.id, weather: Object.hasOwn(WEATHER, settings.weather) ? settings.weather : "clear", venue: oneOf(settings.venue, VENUES, "runway"),
    rounds: clamp(Math.round(Number(settings.rounds) || 5), 3, 8), round: 1, lives: MAX_LIVES, total: 0, goArounds: 0, roundScores: [], message: "", time: 0,
  };
  startRound(s, settings, ac, random);
  return s;
}

// Score a touchdown: accuracy 400, sink rate 300, attitude 200, level bonus up to 100.
export function scoreTouchdown(ac, layout, touch, round, goArounds = 0) {
  const spread = layout.venue === "carrier" ? 60 : 300;
  const accuracy = Math.round(400 * clamp(1 - Math.abs(touch.x - layout.aim) / spread, 0, 1));
  const sink = Math.round(300 * clamp(1 - Math.max(0, touch.vn - 0.8) / Math.max(0.5, ac.maxSink - 0.8), 0, 1));
  const attitude = Math.round(200 * clamp(1 - Math.abs(touch.tilt - 0.08) / 0.2, 0, 1));
  const bonus = Math.min(100, 25 * round);
  const penalty = 150 * goArounds;
  return { accuracy, sink, attitude, bonus, penalty, total: Math.max(0, accuracy + sink + attitude + bonus - penalty) };
}

// Validate a saved state (untrusted JSON); anything malformed falls back to a fresh run. Saved aircraft/weather/venue/rounds win over live settings.
export function restoreState(saved, settings, random) {
  if (!isObj(saved) || !isObj(saved.layout)) return initState(settings, random);
  const ac = getAircraft(aircraftId(saved.aircraft, settings.aircraft));
  const f = sanitizeFlight(saved.f, ac);
  const terrainDef = sanitizeTerrainDef(saved.terrainDef, ["sea", "flat"]);
  const Ly = saved.layout;
  const phase = oneOf(saved.phase, PHASES, null);
  if (!f || !terrainDef || !phase || !["x0", "x1", "y0", "aim"].every((k) => Number.isFinite(Ly[k]))) return initState(settings, random);
  const T = isObj(saved.touch) ? saved.touch : null;
  const touch = T && Number.isFinite(T.x) && Number.isFinite(T.vn) && Number.isFinite(T.tilt)
    ? { x: clamp(T.x, -1e7, 1e7), vn: clamp(T.vn, -100, 100), tilt: clamp(T.tilt, -10, 10), damage: finite(T.damage, 0, 0, 1e5), speed: finite(T.speed, 0, 0, 2000), surface: oneOf(T.surface, ["runway", "deck", "ground", "water", "building"], "runway") } : null;
  if ((phase === "rollout" || phase === "result") && !touch) return initState(settings, random);
  const B = isObj(saved.breakdown) ? saved.breakdown : null;
  const settingsOf = { weather: Object.hasOwn(WEATHER, saved.weather) ? saved.weather : "clear", venue: oneOf(saved.venue, VENUES, oneOf(settings.venue, VENUES, "runway")) };
  const layout = { venue: oneOf(Ly.venue, ["runway", "carrier"], "runway"), seed: finite(Ly.seed, 1, -1e9, 1e9), x0: clamp(Ly.x0, -1e7, 1e7), x1: clamp(Ly.x1, -1e7, 1e7), y0: clamp(Ly.y0, -1e4, 1e5), aim: clamp(Ly.aim, -1e7, 1e7), terrainDef };
  return {
    aircraft: ac.id, ...settingsOf, rounds: Math.round(finite(saved.rounds, clamp(Math.round(Number(settings.rounds) || 5), 3, 8), 3, 8)),
    round: Math.round(finite(saved.round, 1, 1, 8)), lives: Math.round(finite(saved.lives, 1, 0, MAX_LIVES)), total: finite(saved.total, 0, 0, 12000), goArounds: Math.round(finite(saved.goArounds, 0, 0, 100)),
    roundScores: list(saved.roundScores, 8, (v) => (Number.isFinite(v) ? clamp(v, 0, 2000) : null)), message: str(saved.message, ""), time: finite(saved.time, 0, 0, 1e7),
    layout, terrainDef, wind: finite(saved.wind, 0, -60, 60), turbulence: finite(saved.turbulence, 0, 0, 2), f, phase, touch, arrested: saved.arrested === true,
    pause: finite(saved.pause, 0, 0, 10), failReason: saved.failReason === null ? null : str(saved.failReason, null), t: finite(saved.t, 0, 0, 1e7),
    breakdown: B ? { accuracy: finite(B.accuracy, 0, 0, 1000), sink: finite(B.sink, 0, 0, 1000), attitude: finite(B.attitude, 0, 0, 1000), bonus: finite(B.bonus, 0, 0, 1000), penalty: finite(B.penalty, 0, 0, 1e5), total: finite(B.total, 0, 0, 3000) } : null,
  };
}

export function create({ settings = {}, saved, random = Math.random } = {}) {
  const s = saved ? restoreState(saved, settings, random) : initState(settings, random);
  const ac = getAircraft(s.aircraft);
  const rounds = s.rounds;
  const fx = createFx();
  let terrain = createTerrain(s.terrainDef), terrainFor = s.terrainDef;
  const currentTerrain = () => {
    if (terrainFor !== s.terrainDef) { terrainFor = s.terrainDef; terrain = createTerrain(terrainFor); }
    return terrain;
  };
  const game = {
    over: null,
    state: s,
    rounds,
    get level() { return s.round; },
    get score() { return Math.round(s.total); },
    hud() {
      const dev = s.f.x < s.layout.x0 ? s.f.y - glideSlopeAlt(s.layout, s.f.x) : 0;
      return [
        { label: "Round", value: `${s.round}/${rounds}` },
        { label: "Lives", value: s.lives },
        { label: "Glide slope", value: `${dev >= 0 ? "+" : ""}${Math.round(dev)} m` },
        { label: "Wind", value: `${Math.round(-s.wind)} m/s ${s.wind <= 0 ? "head" : "tail"}` },
        ...flightHud(s.f, ac).slice(0, 3),
      ];
    },
    snapshot: () => JSON.parse(JSON.stringify(s)),
    update(dt, input) {
      if (game.over) return;
      step(s, dt, readControls(input), ac, { terrain: currentTerrain(), wind: s.wind, turbulence: s.turbulence, seed: s.terrainDef.seed }, random, fx, game, s, rounds);
      fx.update(dt);
    },
    render(ctx) {
      drawFrame(ctx, s, ac, currentTerrain(), fx, getWeather(s.weather));
    },
  };
  return game;
}

function failRound(s, reason) {
  s.lives--;
  s.phase = "fail";
  s.failReason = reason;
  s.pause = RESULT_PAUSE;
  s.message = reason;
  beep(120, 0.3, { type: "sawtooth" });
}

// One simulation step (exported for tests).
export function step(s, dt, ctl, ac, env, random, fx, game, settings, rounds = 5) {
  if (game.over) return;
  s.time += dt;
  if (s.phase === "fail" || s.phase === "result") {
    s.pause -= dt;
    if (s.pause > 0) return;
    if (s.phase === "fail" && s.lives <= 0) { game.over = { completed: false, summary: `Out of attempts in round ${s.round}: ${s.roundScores.length} landing${s.roundScores.length === 1 ? "" : "s"} completed.` }; return; }
    if (s.phase === "result") {
      if (s.round >= rounds) { game.over = { completed: true, summary: `All ${rounds} landings completed for ${Math.round(s.total)} points.` }; return; }
      s.round++;
    }
    startRound(s, settings, ac, random);
    return;
  }
  const f = s.f, layout = s.layout;
  s.t += dt;
  if (ctl.extraPressed) toggleGear(f);
  if (ctl.extra2Pressed) cycleFlaps(f);
  const landed = s.phase === "rollout";
  const flightCtl = landed ? { ...ctl, throttleSet: 0, brake: true, arrest: s.arrested } : ctl;
  const events = stepFlight(f, ac, dt, flightCtl, env);
  for (const e of events) {
    if (e.type === "touchdown" && s.phase === "approach") {
      const surface = e.surface;
      if (surface !== "runway" && surface !== "deck") { if (f.crashed) explode(fx, f.x, f.y, random); failRound(s, e.x < layout.x0 ? "Landed short of the runway" : "Off the runway"); return; }
      s.touch = e;
      s.phase = "rollout";
      if (surface === "deck" && e.x >= layout.x0 + WIRES.from && e.x <= layout.x0 + WIRES.to) { s.arrested = true; s.message = "Wire caught!"; }
      beep(e.damage > 0 ? 100 : 300, 0.15, { type: "triangle" });
    } else if (e.type === "crash") { explode(fx, f.x, f.y, random, 1.2); failRound(s, "Crashed on landing"); return; }
    else if (e.type === "stopped" && s.phase === "rollout") {
      s.breakdown = scoreTouchdown(ac, layout, s.touch, s.round, s.goArounds);
      s.total += s.breakdown.total;
      s.roundScores.push(s.breakdown.total);
      s.goArounds = 0;
      s.phase = "result";
      s.pause = RESULT_PAUSE;
      s.message = `Round ${s.round}: +${s.breakdown.total}`;
      beep(740, 0.15);
      return;
    }
  }
  if (s.phase === "rollout" && f.x > layout.x1 + 5) { failRound(s, "Ran off the end of the runway"); return; }
  if (s.phase === "approach" && !f.onGround && (f.x > layout.x1 + 40 || f.y - layout.y0 > 600)) {
    s.goArounds++;
    s.message = "Go-around: new approach (-150)";
    const keep = s.goArounds, msg = s.message;
    startRound(s, settings, ac, random);
    s.goArounds = keep; s.message = msg;
  }
}

function drawFrame(ctx, s, ac, terrain, fx, weather) {
  const f = s.f, layout = s.layout;
  const cam = cameraFor(f, terrain, zoomFor(agl(f, terrain), 0.55, 1.2));
  drawWorld(ctx, cam, terrain, { theme: weather.theme, t: s.time });
  // Glide slope guide and aim point
  ctx.strokeStyle = "rgba(250,204,21,0.7)";
  ctx.setLineDash([8, 8]);
  ctx.beginPath();
  const from = toScreen(cam, layout.aim - 3200, glideSlopeAlt(layout, layout.aim - 3200)), to = toScreen(cam, layout.aim, layout.y0);
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
  ctx.setLineDash([]);
  const aim = toScreen(cam, layout.aim, layout.y0);
  ctx.fillStyle = "#facc15";
  ctx.fillRect(aim.x - 3, aim.y - 8, 6, 6);
  if (layout.venue === "carrier") {
    ctx.fillStyle = "#e2e8f0";
    for (const wx of [60, 100, 140]) { const p = toScreen(cam, layout.x0 + wx, layout.y0); ctx.fillRect(p.x - 1, p.y - 4, 2, 4); }
  }
  fx.draw(ctx, cam);
  if (!f.crashed) drawAircraft(ctx, f, ac, cam);
  drawInstruments(ctx, f, ac, { agl: agl(f, terrain) });
  // Glide slope deviation meter
  const dev = f.x < layout.x0 ? clamp(f.y - glideSlopeAlt(layout, f.x), -40, 40) : 0;
  ctx.fillStyle = "rgba(2,6,23,0.6)";
  ctx.fillRect(W - 34, 70, 22, 150);
  ctx.fillStyle = "#475569";
  ctx.fillRect(W - 30, 144, 14, 2);
  ctx.fillStyle = Math.abs(dev) < 8 ? "#4ade80" : "#f87171";
  ctx.fillRect(W - 30, 145 - dev * 1.7 - 4, 14, 8);
  text(ctx, "GS", W - 23, 84, { size: 10, align: "center", color: "#cbd5e1" });
  text(ctx, `${layout.venue === "carrier" ? "Carrier" : "Runway"} - round ${s.round}  lives ${s.lives}`, W / 2, 22, { size: 14, align: "center", color: "#f8fafc" });
  if (s.phase === "result" && s.breakdown) {
    const b = s.breakdown;
    bannerText(ctx, `Touchdown +${b.total}  (acc ${b.accuracy} / sink ${b.sink} / attitude ${b.attitude})`, { y: 70, size: 15, color: "#bbf7d0" });
  } else if (s.phase === "fail") bannerText(ctx, s.message, { y: 70, size: 18, color: "#fecaca" });
  else if (s.message && s.phase === "approach" && s.t < 3) bannerText(ctx, s.message, { y: 70, size: 15, color: "#fde68a" });
  if (s.phase === "approach" && !f.gearDown) text(ctx, "Lower landing gear (E)", W / 2, 44, { size: 14, align: "center", color: "#fbbf24" });
}

export default { width: W, height: H, create };
