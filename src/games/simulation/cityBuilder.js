import { clamp, roundRect, text } from "../../platform/draw.js";
import { beep } from "../../platform/sound.js";
import {
  evaluate, createCity, isBankrupt, isFinished, MONTHS_PER_YEAR, place, restore, scoreOf, SECONDS_PER_YEAR,
  serialize, summaryOf, tickMonth, TOOL_ORDER, TOOLS, happinessOf,
} from "./cityLogic.js";

// City Building Simulator (canvas): map on the left, tool palette + stats on the right.
export const W = 800;
export const H = 480;
const MAP_W = 600;
const PANEL_X = MAP_W;
const BTN_H = 30;
const BTN_GAP = 3;
const BTN_Y0 = 50;
const MONTH_SECONDS = SECONDS_PER_YEAR / MONTHS_PER_YEAR;

const COLORS = { ".": "#2f4a2b", "~": "#1d4e89", r: "#3a3f4b", b: "#6b5b3a", h: "#e9b872", s: "#38bdf8", f: "#94a3b8", p: "#facc15", k: "#16a34a" };

export function toolAtPanel(px, py) {
  if (px < PANEL_X + 6 || px > W - 6) return null;
  const i = Math.floor((py - BTN_Y0) / (BTN_H + BTN_GAP));
  if (i < 0 || i >= TOOL_ORDER.length) return null;
  const top = BTN_Y0 + i * (BTN_H + BTN_GAP);
  return py >= top && py <= top + BTN_H ? TOOL_ORDER[i] : null;
}

export function create({ settings = {}, saved, random = Math.random } = {}) {
  const city = (saved?.city ? restore(saved.city) : null)
    ?? createCity({ size: settings.size, terrain: settings.terrain, difficulty: settings.difficulty, years: Number(settings.years) || 15, random });
  const cell = MAP_W / city.cols;
  const ui = { tool: TOOL_ORDER.includes(saved?.tool) ? saved.tool : "road", fast: false, acc: Number.isFinite(saved?.acc) ? clamp(saved.acc, 0, 1000) : 0, hover: null, lastPaint: -1, message: "", messageT: 0, stats: evaluate(city), taxHold: 0 };
  city.happiness = happinessOf(city, ui.stats);

  const say = (msg) => { ui.message = msg; ui.messageT = 2.2; };
  const refresh = () => { ui.stats = evaluate(city); city.happiness = happinessOf(city, ui.stats); };

  const game = {
    level: 1,
    over: null,
    get score() { return scoreOf(city); },
    city,
    ui,
    hud: () => [
      { label: "Year", value: `${Math.min(city.years, Math.floor(city.month / MONTHS_PER_YEAR) + 1)}/${city.years}` },
      { label: "Budget", value: `$${Math.round(city.budget)}` },
      { label: "Population", value: `${Math.floor(city.pop)}/${city.targetPop}` },
      { label: "Happiness", value: `${city.happiness}%` },
    ],
    snapshot: () => ({ city: serialize(city), tool: ui.tool, acc: ui.acc }),
    update(dt, input) {
      if (game.over) return;
      ui.messageT = Math.max(0, ui.messageT - dt);
      const p = input.pointer;
      ui.hover = (p.clicked || p.down || p.inside !== false) && p.x >= 0 && p.x < MAP_W ? { x: Math.floor(p.x / cell), y: Math.floor(p.y / cell) } : null;
      if (input.pressed.extra) ui.tool = TOOL_ORDER[(TOOL_ORDER.indexOf(ui.tool) + 1) % TOOL_ORDER.length];
      if (input.pressed.action) ui.fast = !ui.fast;
      if (input.pressed.right) city.tax = clamp(city.tax + 1, 0, 20);
      if (input.pressed.left) city.tax = clamp(city.tax - 1, 0, 20);
      if (p.clicked) {
        const picked = toolAtPanel(p.x, p.y);
        if (picked) ui.tool = picked;
        else if (p.x >= PANEL_X + 6 && p.y > 380) {
          if (p.y >= 392 && p.y <= 420) city.tax = clamp(city.tax + (p.x < PANEL_X + 100 ? -1 : 1), 0, 20);
          else if (p.y > 424) ui.fast = !ui.fast;
        }
      }
      if ((p.clicked || p.down) && ui.hover && p.x < MAP_W) {
        const key = ui.hover.y * city.cols + ui.hover.x;
        if (p.clicked || key !== ui.lastPaint) {
          ui.lastPaint = key;
          const res = place(city, ui.tool, ui.hover.x, ui.hover.y);
          if (res.ok) { refresh(); beep(ui.tool === "bulldoze" ? 200 : 520, 0.05); } else if (p.clicked) say(res.reason);
        }
      }
      if (!p.down) ui.lastPaint = -1;

      ui.acc += dt * (ui.fast ? 2.5 : 1);
      while (ui.acc >= MONTH_SECONDS && !game.over) {
        ui.acc -= MONTH_SECONDS;
        tickMonth(city, random);
        refresh();
        if (isBankrupt(city) || isFinished(city)) {
          game.over = { completed: !isBankrupt(city) && city.reachedTarget, summary: summaryOf(city) };
        }
      }
    },
    render(ctx) { drawFrame(ctx, game); },
  };
  return game;
}

function drawTile(ctx, t, px, py, c) {
  ctx.fillStyle = COLORS[t] ?? COLORS["."];
  ctx.fillRect(px, py, c, c);
  if (t === "h") {
    ctx.fillStyle = "#b45309";
    ctx.fillRect(px + c * 0.15, py + c * 0.15, c * 0.7, c * 0.3);
  } else if (t === "s") {
    ctx.fillStyle = "#0c4a6e";
    ctx.fillRect(px + c * 0.2, py + c * 0.5, c * 0.6, c * 0.35);
  } else if (t === "f") {
    ctx.fillStyle = "#475569";
    ctx.fillRect(px + c * 0.2, py + c * 0.2, c * 0.2, c * 0.6);
    ctx.fillRect(px + c * 0.55, py + c * 0.35, c * 0.25, c * 0.45);
  } else if (t === "p") {
    text(ctx, "⚡", px + c / 2, py + c * 0.72, { size: c * 0.6, align: "center", color: "#78350f" });
  } else if (t === "k") {
    ctx.fillStyle = "#14532d";
    ctx.beginPath();
    ctx.arc(px + c / 2, py + c / 2, c * 0.28, 0, Math.PI * 2);
    ctx.fill();
  } else if (t === "r" || t === "b") {
    ctx.fillStyle = "#9ca3af";
    ctx.fillRect(px + c * 0.45, py + c * 0.45, c * 0.1, c * 0.1);
  }
}

function drawFrame(ctx, game) {
  const { city, ui } = game;
  const cell = MAP_W / city.cols;
  ctx.fillStyle = "#0b1020";
  ctx.fillRect(0, 0, W, H);
  for (let y = 0; y < city.rows; y++) for (let x = 0; x < city.cols; x++) drawTile(ctx, city.tiles[y * city.cols + x], x * cell, y * cell, cell);
  ctx.strokeStyle = "rgba(255,255,255,0.05)";
  for (let x = 0; x <= city.cols; x++) { ctx.beginPath(); ctx.moveTo(x * cell, 0); ctx.lineTo(x * cell, city.rows * cell); ctx.stroke(); }
  for (let y = 0; y <= city.rows; y++) { ctx.beginPath(); ctx.moveTo(0, y * cell); ctx.lineTo(MAP_W, y * cell); ctx.stroke(); }
  for (const [x, y] of ui.stats.disconnected) {
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(x * cell + cell * 0.7, y * cell + 2, cell * 0.25, cell * 0.25);
  }
  if (ui.hover && ui.hover.x < city.cols && ui.hover.y < city.rows) {
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.strokeRect(ui.hover.x * cell + 1, ui.hover.y * cell + 1, cell - 2, cell - 2);
    ctx.lineWidth = 1;
  }

  ctx.fillStyle = "#141b31";
  ctx.fillRect(PANEL_X, 0, W - PANEL_X, H);
  TOOL_ORDER.forEach((id, i) => {
    const y = BTN_Y0 + i * (BTN_H + BTN_GAP);
    ctx.fillStyle = ui.tool === id ? "#7c5cff" : "#1c2542";
    roundRect(ctx, PANEL_X + 6, y, W - PANEL_X - 12, BTN_H, 8);
    ctx.fill();
    text(ctx, TOOLS[id].label, PANEL_X + 16, y + 20, { size: 14 });
    const cost = id === "bulldoze" ? "50% back" : `$${TOOLS[id].cost}`;
    text(ctx, cost, W - 14, y + 20, { size: 12, align: "right", color: "#c7d2fe" });
  });
  const s = ui.stats;
  const lines = [
    `Jobs ${s.jobs}  Housing ${s.capacity}`,
    `Power ${Math.round(s.powerRatio * 100)}%  Income ${Math.round(city.lastIncome)}/mo`,
    `Unlinked buildings: ${s.disconnected.length}`,
  ];
  lines.forEach((l, i) => text(ctx, l, PANEL_X + 10, 302 + i * 18, { size: 12, color: "#93a0c4" }));
  if (city.event) text(ctx, city.event.kind === "boom" ? "Economic boom!" : "Recession", PANEL_X + 10, 366, { size: 13, color: city.event.kind === "boom" ? "#4ade80" : "#f87171" });
  ctx.fillStyle = "#1c2542";
  roundRect(ctx, PANEL_X + 6, 392, W - PANEL_X - 12, 28, 8);
  ctx.fill();
  text(ctx, "-", PANEL_X + 20, 412, { size: 18 });
  text(ctx, `Tax ${city.tax}%`, PANEL_X + 100, 412, { size: 14, align: "center" });
  text(ctx, "+", W - 20, 412, { size: 18, align: "right" });
  text(ctx, ui.fast ? "Speed x2.5 (click)" : "Speed x1 (click)", PANEL_X + 100, 446, { size: 12, align: "center", color: "#93a0c4" });
  if (ui.messageT > 0) text(ctx, ui.message, MAP_W / 2, H - 12, { size: 14, align: "center", color: "#fca5a5" });
  if (ui.hover && ui.tool !== "bulldoze") text(ctx, `${TOOLS[ui.tool].label} $${TOOLS[ui.tool].cost}`, 8, 16, { size: 12, color: "#e8ecf8" });
}

export default { width: W, height: H, create };
