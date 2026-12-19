import { clamp, lerp, roundRect, text } from "../../platform/draw.js";
import { beep } from "../../platform/sound.js";
import { BARRIERS, runCrashTest, TEST_VEHICLES } from "./crashPhysics.js";
import { isObj, overlay, restoreResult } from "./crashKit.js";
import { numSetting } from "./crashKit.js";

// Crash Testing Simulator: pick a vehicle, a barrier and an impact speed, run the test and read the physics:
// crush, deceleration, dummy injury criteria and a safety rating. Finish a series with a passing average to win.
export const W = 800;
export const H = 480;
export const APPROACH_TIME = 1.4;
export const REPLAY_TIME = 2.4;
export const PASS_RATING = 60;
export const PASS_MIN_SPEED = 45;
export const SPEED_MIN = 20;
export const SPEED_MAX = 120;
export const SPEED_STEP = 5;
const ROWS = ["Vehicle", "Barrier", "Impact speed", "Run test"];
const VEHICLE_KEYS = Object.keys(TEST_VEHICLES);
const BARRIER_KEYS = Object.keys(BARRIERS);

export function newState(settings = {}) {
  const pick = (key, list, fallback) => (list.includes(settings[key]) ? settings[key] : fallback);
  return {
    phase: "setup", cursor: 0, repeat: 0, t: 0,
    config: {
      vehicle: pick("vehicle", VEHICLE_KEYS, "sedan"), barrier: pick("barrier", BARRIER_KEYS, "wall"),
      speedKmh: Math.round(numSetting(settings.speed, 55, SPEED_MIN, SPEED_MAX) / SPEED_STEP) * SPEED_STEP,
      seatbelt: settings.seatbelt !== false && settings.seatbelt !== "false", airbag: settings.airbag !== false && settings.airbag !== "false",
    },
    total: Math.round(numSetting(settings.series, 3, 1, 8)), tests: [], current: null, points: 0, result: null,
  };
}

const asConfig = (c) => ({
  vehicle: VEHICLE_KEYS.includes(c?.vehicle) ? c.vehicle : "sedan", barrier: BARRIER_KEYS.includes(c?.barrier) ? c.barrier : "wall",
  speedKmh: Math.round(numSetting(c?.speedKmh, 55, SPEED_MIN, SPEED_MAX) / SPEED_STEP) * SPEED_STEP,
  seatbelt: c?.seatbelt !== false, airbag: c?.airbag !== false,
});

// Compact save: finished tests are stored as their configs (crash tests are deterministic) and re-run on restore.
export function packState(s) {
  return {
    phase: s.phase === "result" ? "result" : "setup", cursor: s.cursor, total: s.total, config: s.config, result: s.result,
    tests: s.tests.map((t) => ({ vehicle: t.vehicle, barrier: t.barrier, speedKmh: t.speedKmh, seatbelt: t.seatbelt, airbag: t.airbag })),
  };
}

export function restoreState(saved, settings) {
  const s = newState(settings);
  if (!isObj(saved)) return s;
  s.config = asConfig(isObj(saved.config) ? saved.config : s.config);
  overlay(s, saved, { cursor: [0, ROWS.length - 1, true], total: [1, 8, true] });
  if (Array.isArray(saved.tests)) {
    s.tests = saved.tests.slice(0, s.total).filter(isObj).map((t) => runCrashTest(asConfig(t)));
    s.points = s.tests.reduce((a, t) => a + t.points, 0);
  }
  if (saved.phase === "result" && s.tests.length) { s.phase = "result"; s.current = s.tests[s.tests.length - 1]; s.t = APPROACH_TIME + REPLAY_TIME; }
  s.result = restoreResult(saved.result);
  return s;
}

// Changes the highlighted setup row by one step in direction dir (+1 / -1).
export function adjust(s, dir) {
  const c = s.config;
  if (s.cursor === 0) c.vehicle = VEHICLE_KEYS[(VEHICLE_KEYS.indexOf(c.vehicle) + dir + VEHICLE_KEYS.length) % VEHICLE_KEYS.length];
  else if (s.cursor === 1) c.barrier = BARRIER_KEYS[(BARRIER_KEYS.indexOf(c.barrier) + dir + BARRIER_KEYS.length) % BARRIER_KEYS.length];
  else if (s.cursor === 2) c.speedKmh = clamp(c.speedKmh + dir * SPEED_STEP, SPEED_MIN, SPEED_MAX);
}

export function launch(s) {
  s.current = runCrashTest(s.config);
  s.phase = "run";
  s.t = 0;
}

export const seriesSummary = (tests) => {
  const n = Math.max(1, tests.length);
  const avgRating = tests.reduce((a, t) => a + t.rating, 0) / n;
  const avgSpeed = tests.reduce((a, t) => a + t.speedKmh, 0) / n;
  return { avgRating: Math.round(avgRating), avgSpeed: Math.round(avgSpeed), passed: avgRating >= PASS_RATING && avgSpeed >= PASS_MIN_SPEED };
};

export function step(s, dt, input) {
  if (s.result) return;
  const pressed = input.pressed ?? {}, down = input.down ?? {};
  if (s.phase === "setup") {
    if (pressed.up) s.cursor = (s.cursor + ROWS.length - 1) % ROWS.length;
    if (pressed.down) s.cursor = (s.cursor + 1) % ROWS.length;
    const dir = (pressed.right ? 1 : 0) - (pressed.left ? 1 : 0);
    if (dir) { adjust(s, dir); s.repeat = 0.35; }
    else if (s.cursor === 2 && (down.left || down.right) && !(down.left && down.right)) {
      s.repeat -= dt;
      if (s.repeat <= 0) { adjust(s, down.right ? 1 : -1); s.repeat = 0.08; }
    }
    if (pressed.action) launch(s);
  } else if (s.phase === "run") {
    const before = s.t;
    s.t += dt;
    if (before < APPROACH_TIME && s.t >= APPROACH_TIME) beep(60, 0.25, { type: "sawtooth" });
    if (s.t >= APPROACH_TIME + REPLAY_TIME) {
      s.phase = "result";
      s.tests.push(s.current);
      s.points += s.current.points;
    }
  } else if (s.phase === "result" && pressed.action) {
    if (s.tests.length >= s.total) {
      const sum = seriesSummary(s.tests);
      s.result = {
        completed: sum.passed,
        summary: sum.passed ? `Series passed: average rating ${sum.avgRating}/100 at ${sum.avgSpeed} km/h.`
          : `Series failed: average rating ${sum.avgRating}/100 at ${sum.avgSpeed} km/h (need ${PASS_RATING}+ at ${PASS_MIN_SPEED}+ km/h).`,
      };
    } else { s.phase = "setup"; s.current = null; s.cursor = 0; }
  }
}

export function create({ settings = {}, saved } = {}) {
  const s = restoreState(saved, settings);
  const game = {
    level: 1,
    over: s.result ?? null,
    get score() { return s.points; },
    state: s,
    hud: () => [
      { label: "Test", value: `${Math.min(s.tests.length + (s.phase === "result" ? 0 : 1), s.total)}/${s.total}` },
      { label: "Avg rating", value: s.tests.length ? seriesSummary(s.tests).avgRating : "-" },
    ],
    snapshot: () => packState(s),
    update(dt, input) {
      if (game.over) return;
      step(s, dt, input);
      game.over = s.result;
    },
    render(ctx) { drawFrame(ctx, s); },
  };
  return game;
}

const easeIn = (u) => u * u;
const GROUND = 350;

function drawFrame(ctx, s) {
  ctx.fillStyle = "#0f172a"; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#1e293b"; ctx.fillRect(0, GROUND, W, H - GROUND);
  ctx.strokeStyle = "#334155"; ctx.lineWidth = 1;
  for (let x = 0; x < W; x += 50) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, GROUND); ctx.stroke(); }
  if (s.phase === "setup") return drawSetup(ctx, s);
  const t = s.current;
  const u = clamp((s.t - APPROACH_TIME) / REPLAY_TIME, 0, 1);
  const k = Math.round(u * (t.profile.crush.length - 1));
  if (t.barrier === "side") drawSideScene(ctx, t, s.t, u, k); else drawFrontScene(ctx, t, s.t, u, k);
  drawGraph(ctx, t, s.phase === "result" ? 1 : u);
  text(ctx, `${TEST_VEHICLES[t.vehicle].label} - ${BARRIERS[t.barrier].label} - ${t.speedKmh} km/h`, 20, 30, { size: 16, color: "#e2e8f0" });
  if (s.phase === "result") drawResult(ctx, s, t);
}

function drawSetup(ctx, s) {
  text(ctx, "CRASH TEST LAB", W / 2, 50, { size: 28, color: "#38bdf8", align: "center", weight: "800" });
  text(ctx, `Test ${s.tests.length + 1} of ${s.total}  -  pass: average rating ${PASS_RATING}+ at ${PASS_MIN_SPEED}+ km/h`, W / 2, 78, { size: 14, color: "#94a3b8", align: "center" });
  const values = [TEST_VEHICLES[s.config.vehicle].label, BARRIERS[s.config.barrier].label, `${s.config.speedKmh} km/h`, "Press Space / Enter"];
  ROWS.forEach((label, i) => {
    const y = 120 + i * 56, on = s.cursor === i;
    ctx.fillStyle = on ? "rgba(56,189,248,0.2)" : "rgba(30,41,59,0.8)";
    roundRect(ctx, 150, y, 500, 44, 8); ctx.fill();
    text(ctx, label, 170, y + 28, { size: 16, color: on ? "#7dd3fc" : "#94a3b8" });
    text(ctx, on && i < 3 ? `<  ${values[i]}  >` : values[i], 630, y + 28, { size: 16, color: "#f8fafc", align: "right" });
  });
  text(ctx, `Seatbelt ${s.config.seatbelt ? "on" : "OFF"}   Airbag ${s.config.airbag ? "on" : "OFF"}   Dummy: 78 kg`, W / 2, 360, { size: 14, color: "#cbd5e1", align: "center" });
  s.tests.forEach((t, i) => text(ctx, `Test ${i + 1}: ${TEST_VEHICLES[t.vehicle].label}, ${BARRIERS[t.barrier].label.split(" (")[0]}, ${t.speedKmh} km/h -> ${t.rating}/100 (${t.stars} stars)`, 150, 395 + i * 18, { size: 13, color: "#a5b4fc" }));
}

function carSideBody(ctx, x, y, w, h, crushPx, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + h * 0.45);
  ctx.lineTo(x + w * 0.22, y + h * 0.4);
  ctx.lineTo(x + w * 0.3, y);
  ctx.lineTo(x + w * 0.68, y);
  ctx.lineTo(x + w * 0.78 - crushPx * 0.5, y + h * 0.42);
  ctx.lineTo(x + w - crushPx, y + h * 0.5 + crushPx * 0.15);
  ctx.lineTo(x + w - crushPx * 0.8, y + h);
  ctx.closePath(); ctx.fill();
}

function drawFrontScene(ctx, t, time, u, k) {
  const barrierX = 600, carW = 190, carH = 52, scale = 42;
  const crushPx = t.profile.crush[k] * scale;
  const startX = 30, impactX = barrierX - carW;
  const carX = time < APPROACH_TIME ? lerp(startX, impactX, easeIn(time / APPROACH_TIME)) : impactX;
  const kind = t.barrier;
  ctx.fillStyle = "#64748b";
  if (kind === "pole") ctx.fillRect(barrierX, GROUND - 200, 14, 200);
  else { ctx.fillRect(barrierX, GROUND - 170, 40, 170); if (kind === "offset") { ctx.fillStyle = "#f59e0b"; ctx.fillRect(barrierX, GROUND - 170, 40, 70); } }
  carSideBody(ctx, carX, GROUND - carH - 10, carW, carH, time < APPROACH_TIME ? 0 : crushPx, "#3b82f6");
  ctx.fillStyle = "#0f172a";
  for (const wx of [carX + 40, carX + carW - 40 - crushPx * 0.5]) { ctx.beginPath(); ctx.arc(wx, GROUND - 10, 12, 0, Math.PI * 2); ctx.fill(); }
  const lean = time < APPROACH_TIME ? 0 : clamp(t.profile.dummy[k] / 60, 0, 1) * 16 + (u > 0.3 ? 6 : 0);
  ctx.fillStyle = "#fde047";
  ctx.beginPath(); ctx.arc(carX + carW * 0.5 + lean, GROUND - carH - 2, 8, 0, Math.PI * 2); ctx.fill();
  if (time >= APPROACH_TIME && u < 0.35) { ctx.fillStyle = "rgba(250,204,21,0.8)"; for (let i = 0; i < 6; i++) ctx.fillRect(barrierX - 6 - i * 3, GROUND - 60 - i * 14, 4, 4); }
}

function drawSideScene(ctx, t, time, u, k) {
  const carW = 64, carH = 170, cx = 330, cy = 190, scale = 90;
  const crushPx = t.profile.crush[k] * scale;
  const barrierX = time < APPROACH_TIME ? lerp(760, cx + carW / 2 + 4, easeIn(time / APPROACH_TIME)) : cx + carW / 2 + 4 - crushPx;
  ctx.fillStyle = "#3b82f6";
  ctx.fillRect(cx - carW / 2, cy - carH / 2, carW - (time < APPROACH_TIME ? 0 : crushPx), carH);
  ctx.fillStyle = "#bae6fd"; ctx.fillRect(cx - carW / 2 + 8, cy - 40, 20, 80);
  ctx.fillStyle = "#fde047"; ctx.beginPath(); ctx.arc(cx - 8 + (time < APPROACH_TIME ? 0 : clamp(t.profile.dummy[k] / 60, 0, 1) * 10), cy, 9, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#f59e0b"; ctx.fillRect(barrierX, cy - 60, 90, 120);
  text(ctx, "moving barrier", barrierX + 45, cy + 80, { size: 12, color: "#fbbf24", align: "center" });
}

function drawGraph(ctx, t, upTo) {
  const x0 = 470, y0 = 440, w = 310, h = 70;
  ctx.fillStyle = "rgba(2,6,23,0.8)"; ctx.fillRect(x0 - 8, y0 - h - 16, w + 16, h + 24);
  text(ctx, "Vehicle deceleration (g)", x0, y0 - h - 3, { size: 11, color: "#94a3b8" });
  const max = Math.max(60, ...t.profile.decel);
  ctx.strokeStyle = "#f87171"; ctx.lineWidth = 2; ctx.beginPath();
  const n = Math.max(1, Math.round(upTo * (t.profile.decel.length - 1)));
  for (let i = 0; i <= n; i++) {
    const px = x0 + (i / (t.profile.decel.length - 1)) * w, py = y0 - (t.profile.decel[i] / max) * h;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();
}

function drawResult(ctx, s, t) {
  ctx.fillStyle = "rgba(2,6,23,0.88)"; roundRect(ctx, 20, 50, 400, 230, 10); ctx.fill();
  text(ctx, `Safety rating ${t.rating}/100  ${"*".repeat(t.stars)}${"-".repeat(5 - t.stars)}`, 36, 82, { size: 20, color: t.rating >= PASS_RATING ? "#4ade80" : "#f87171", weight: "800" });
  const rows = [
    `Peak deceleration: ${t.peakG.toFixed(0)} g`, `Crush: ${(t.crush * 100).toFixed(0)} cm of ${(t.crushLimit * 100).toFixed(0)} cm usable`,
    `Cabin intrusion: ${(t.intrusion * 100).toFixed(0)} cm`, `Head injury (HIC15): ${t.hic.toFixed(0)}`, `Chest (3 ms): ${t.chestG.toFixed(0)} g`,
    `Restraints: ${t.seatbelt ? "belt" : "no belt"}, ${t.airbag ? "airbag" : "no airbag"}`, `+${t.points} points`,
  ];
  rows.forEach((r, i) => text(ctx, r, 36, 112 + i * 24, { size: 15, color: "#e2e8f0" }));
  text(ctx, s.tests.length >= s.total ? "Press Space / Enter for the series result" : "Press Space / Enter for the next test", 36, 296, { size: 14, color: "#7dd3fc" });
}

export default { width: W, height: H, create };
