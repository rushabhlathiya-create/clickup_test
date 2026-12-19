import { clamp, createParticles, roundRect, text } from "../../platform/draw.js";
import { beep } from "../../platform/sound.js";
import {
  advance, COLS, contractFor, CRANES, createProject, inspect, LEVELS, PIECE_ORDER, PIECES, placeAt, restore, scoreOf, serialize, step,
} from "./constructionLogic.js";

// Construction Simulator (canvas): click the site to build with the selected piece; deliver contracts on time and on budget.
export const W = 800;
export const H = 480;
const CELL = 24;
const GROUND_Y = 432; // y of the bottom edge of level 0
const PANEL_X = 600;
const BTN_Y0 = 50, BTN_H = 28, BTN_GAP = 3;
const INSPECT = { x: PANEL_X + 8, y: 420, w: W - PANEL_X - 16, h: 40 };
const COLORS = { F: "#78716c", C: "#cbd5e1", B: "#f59e0b", S: "#60a5fa" };

export const cellFromPoint = (px, py) => (px < 0 || px >= COLS * CELL || py < 0 || py >= GROUND_Y ? null : { x: Math.floor(px / CELL), level: Math.floor((GROUND_Y - py) / CELL) });
export function pieceAtPanel(px, py) {
  if (px < PANEL_X + 8 || px > W - 8) return null;
  const i = Math.floor((py - BTN_Y0) / (BTN_H + BTN_GAP));
  if (i < 0 || i >= PIECE_ORDER.length) return null;
  return py - BTN_Y0 - i * (BTN_H + BTN_GAP) <= BTN_H ? PIECE_ORDER[i] : null;
}
const inInspect = (px, py) => px >= INSPECT.x && px <= INSPECT.x + INSPECT.w && py >= INSPECT.y && py <= INSPECT.y + INSPECT.h;

export function create({ settings = {}, saved, random = Math.random } = {}) {
  const s = (saved?.project ? restore(saved.project) : null) ?? createProject({ crane: settings.crane, difficulty: settings.difficulty, contracts: Number(settings.contracts) || 3 });
  const ui = { piece: PIECE_ORDER.includes(saved?.tool) ? saved.tool : "S", cursor: { x: 12, level: 1 }, hover: null, lastPaint: -1, message: "", messageT: 0, afterT: s.done ? 3 : 0, particles: createParticles(200) };
  const say = (m) => { ui.message = m; ui.messageT = 2.4; };
  const attempt = (x, level) => {
    const r = placeAt(s, ui.piece, x, level);
    if (r.ok) beep(ui.piece === "X" ? 180 : 500, 0.04);
    else say(r.reason);
    return r;
  };
  const doInspect = () => {
    const r = inspect(s);
    if (r.ok) { beep(900, 0.15); say(`Contract delivered! +${r.points}`); ui.afterT = 3; } else say(r.reason);
  };
  const game = {
    level: 1,
    over: null,
    project: s,
    ui,
    get score() { return scoreOf(s); },
    hud: () => [
      { label: "Contract", value: `${s.index + 1}/${s.count}` },
      { label: "Budget", value: `$${Math.round(s.money)}` },
      { label: "Time left", value: `${Math.ceil(s.timeLeft)}s` },
      { label: "Materials", value: s.mats },
    ],
    snapshot: () => ({ project: serialize(s), tool: ui.piece }),
    update(dt, input) {
      if (game.over) return;
      ui.messageT = Math.max(0, ui.messageT - dt);
      ui.particles.update(dt);
      const p = input.pointer;
      const hover = p.clicked || p.down || p.inside !== false ? cellFromPoint(p.x, p.y) : null;
      ui.hover = hover;
      if (input.pressed.extra) ui.piece = PIECE_ORDER[(PIECE_ORDER.indexOf(ui.piece) + 1) % PIECE_ORDER.length];
      if (input.pressed.left) ui.cursor.x = clamp(ui.cursor.x - 1, 0, COLS - 1);
      if (input.pressed.right) ui.cursor.x = clamp(ui.cursor.x + 1, 0, COLS - 1);
      if (input.pressed.up) ui.cursor.level = clamp(ui.cursor.level + 1, 0, LEVELS - 1);
      if (input.pressed.down) ui.cursor.level = clamp(ui.cursor.level - 1, 0, LEVELS - 1);
      if (input.pressed.action) attempt(ui.cursor.x, ui.cursor.level);
      if (input.pressed.extra2) doInspect();
      if (p.clicked) {
        const pc = pieceAtPanel(p.x, p.y);
        if (pc) ui.piece = pc;
        else if (inInspect(p.x, p.y)) doInspect();
      }
      if ((p.clicked || p.down) && hover) {
        const key = hover.level * COLS + hover.x;
        if (p.clicked || key !== ui.lastPaint) { ui.lastPaint = key; ui.cursor = { x: hover.x, level: hover.level }; attempt(hover.x, hover.level); }
      }
      if (!p.down) ui.lastPaint = -1;

      const before = s.cells;
      const events = step(s, dt);
      if (before !== s.cells) {
        for (let i = 0; i < s.cells.length; i++) {
          if (before[i] !== "." && s.cells[i] === ".") ui.particles.burst((i % COLS) * CELL + CELL / 2, GROUND_Y - Math.floor(i / COLS) * CELL - CELL / 2, 14, { speed: 90, life: 0.8, color: COLORS[before[i]], gravity: 300 }, random);
        }
      }
      if (events.includes("collapse")) { beep(110, 0.25, { type: "sawtooth" }); say("Collapse! Unsupported or overloaded pieces fell."); }
      if (events.includes("timeout")) { say("Deadline missed - contract failed."); ui.afterT = 3; }
      if (s.done && ui.afterT > 0) {
        ui.afterT -= dt;
        if (ui.afterT <= 0) {
          const out = advance(s);
          if (out) game.over = out;
        }
      }
    },
    render(ctx) { drawFrame(ctx, game); },
  };
  return game;
}

function drawFrame(ctx, game) {
  const { project: s, ui } = game;
  const derived = s.derived;
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#0b1226";
  ctx.fillRect(0, 0, COLS * CELL, GROUND_Y);
  ctx.strokeStyle = "rgba(255,255,255,0.05)";
  for (let x = 0; x <= COLS; x++) { ctx.beginPath(); ctx.moveTo(x * CELL, 0); ctx.lineTo(x * CELL, GROUND_Y); ctx.stroke(); }
  const reach = CRANES[s.crane].reach;
  for (let l = 0; l <= LEVELS; l++) { ctx.beginPath(); ctx.moveTo(0, GROUND_Y - l * CELL); ctx.lineTo(COLS * CELL, GROUND_Y - l * CELL); ctx.stroke(); }
  ctx.strokeStyle = "#f59e0b66";
  ctx.beginPath();
  ctx.moveTo(0, GROUND_Y - (reach + 1) * CELL);
  ctx.lineTo(COLS * CELL, GROUND_Y - (reach + 1) * CELL);
  ctx.stroke();
  ctx.fillStyle = "#4a3b2a";
  ctx.fillRect(0, GROUND_Y, COLS * CELL, H - GROUND_Y);

  for (let i = 0; i < s.cells.length; i++) {
    const c = s.cells[i];
    if (c === ".") continue;
    const x = (i % COLS) * CELL, y = GROUND_Y - (Math.floor(i / COLS) + 1) * CELL;
    const warning = s.warn[i];
    const blink = warning !== undefined && Math.floor(warning * 8) % 2 === 0;
    ctx.fillStyle = blink ? "#ef4444" : COLORS[c];
    if (c === "C") ctx.fillRect(x + 7, y, CELL - 14, CELL);
    else if (c === "B") ctx.fillRect(x, y + 8, CELL, 8);
    else if (c === "S") ctx.fillRect(x, y + 5, CELL, 14);
    else ctx.fillRect(x, y + 4, CELL, CELL - 4);
    const cap = PIECES[c].cap;
    if (cap && derived?.load && !warning) {
      const util = Math.min(1, derived.load[i] / cap);
      ctx.fillStyle = `hsl(${120 - util * 120} 80% 50%)`;
      ctx.fillRect(x + 2, y + CELL - 3, (CELL - 4) * util, 2);
    }
  }
  ui.particles.draw(ctx);

  if (ui.hover) {
    ctx.strokeStyle = ui.piece === "X" ? "#f87171" : "#fff";
    ctx.lineWidth = 2;
    ctx.strokeRect(ui.hover.x * CELL + 1, GROUND_Y - (ui.hover.level + 1) * CELL + 1, CELL - 2, CELL - 2);
    ctx.lineWidth = 1;
  }
  ctx.strokeStyle = "#facc15";
  ctx.setLineDash([3, 3]);
  ctx.strokeRect(ui.cursor.x * CELL + 3, GROUND_Y - (ui.cursor.level + 1) * CELL + 3, CELL - 6, CELL - 6);
  ctx.setLineDash([]);

  // Side panel.
  ctx.fillStyle = "#141b31";
  ctx.fillRect(PANEL_X, 0, W - PANEL_X, H);
  PIECE_ORDER.forEach((id, i) => {
    const y = BTN_Y0 + i * (BTN_H + BTN_GAP);
    ctx.fillStyle = ui.piece === id ? "#7c5cff" : "#1c2542";
    roundRect(ctx, PANEL_X + 8, y, W - PANEL_X - 16, BTN_H, 8);
    ctx.fill();
    const label = id === "X" ? "Demolish" : PIECES[id].label;
    text(ctx, label, PANEL_X + 16, y + 19, { size: 13 });
    text(ctx, id === "X" ? "50% back" : `$${PIECES[id].cost} / ${PIECES[id].mats}m`, W - 14, y + 19, { size: 11, align: "right", color: "#c7d2fe" });
  });
  const c = contractFor(s);
  const lines = [
    [c.name, "#e8ecf8", 14],
    [`Height ${Math.max(0, derived?.height ?? 0)}/${c.height}   Floors ${derived?.area ?? 0}/${c.area}`, "#93a0c4", 12],
    [`Budget $${Math.round(s.money)} of $${c.budget}`, "#93a0c4", 12],
    [`Crane: ${s.craneCd > 0 ? "working" : "ready"}  reach ${reach}`, "#93a0c4", 12],
    [`Collapsed pieces: ${s.collapsed}`, "#93a0c4", 12],
  ];
  lines.forEach(([t, color, size], i) => text(ctx, t, PANEL_X + 10, 236 + i * 18, { size, color }));
  ctx.fillStyle = "#1c2542";
  ctx.fillRect(PANEL_X + 10, 332, W - PANEL_X - 20, 6);
  ctx.fillStyle = "#38bdf8";
  ctx.fillRect(PANEL_X + 10, 332, (W - PANEL_X - 20) * clamp(s.mats / CRANES[s.crane].yard, 0, 1), 6);
  text(ctx, `Materials ${s.mats}/${CRANES[s.crane].yard}`, PANEL_X + 10, 354, { size: 11, color: "#93a0c4" });
  ctx.fillStyle = derived && !derived.unstable.length && derived.height >= c.height && derived.area >= c.area ? "#16a34a" : "#334155";
  roundRect(ctx, INSPECT.x, INSPECT.y, INSPECT.w, INSPECT.h, 10);
  ctx.fill();
  text(ctx, "Inspect & deliver", INSPECT.x + INSPECT.w / 2, INSPECT.y + 25, { size: 14, align: "center" });

  if (s.pause > 0) {
    ctx.fillStyle = "rgba(5,7,15,0.7)";
    ctx.fillRect(0, 170, COLS * CELL, 100);
    text(ctx, `Contract ${s.index + 1}: ${c.name}`, COLS * CELL / 2, 210, { size: 24, align: "center" });
    text(ctx, `Reach height ${c.height}, ${c.area} floor cells, $${c.budget}, ${c.time}s`, COLS * CELL / 2, 240, { size: 15, align: "center", color: "#c7d2fe" });
  } else if (s.done) {
    const last = s.results[s.results.length - 1];
    text(ctx, last.success ? `Delivered: +${last.points} (quality ${last.quality}%)` : "Contract failed", COLS * CELL / 2, 220, { size: 22, align: "center", color: last.success ? "#4ade80" : "#f87171" });
  }
  if (ui.messageT > 0) text(ctx, ui.message, COLS * CELL / 2, 40, { size: 14, align: "center", color: "#fde68a" });
}

export default { width: W, height: H, create };
