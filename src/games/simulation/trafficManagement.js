import { roundRect, text } from "../../platform/draw.js";
import { beep } from "../../platform/sound.js";
import {
  BOX_HALF, CAR_LEN, CAR_WID, createState, H, intersectionAt, isGreen, layoutFor, LANE_OFFSET, moveSelection, outcomeOf,
  restoreState, scoreOf, snapshotOf, step, strikeLimit, strikesOf, stuckCars, toggleLight, W,
} from "./trafficLogic.js";

// Traffic Management Simulator (canvas): click an intersection (or arrows + Space) to flip its lights.
export { W, H };

export function create({ settings = {}, saved, random = Math.random } = {}) {
  const s = restoreState(saved) ?? createState({ grid: settings.grid, traffic: settings.traffic, lights: settings.lights, duration: Number(settings.duration) || 90, emergency: settings.emergency !== false, random });
  const ui = { notice: "", noticeT: 0 };
  const say = (msg) => { ui.notice = msg; ui.noticeT = 2; };
  const game = {
    level: 1,
    over: null,
    state: s,
    ui,
    get score() { return scoreOf(s); },
    hud: () => [
      { label: "Time left", value: `${Math.max(0, Math.ceil(s.duration - s.t))}s` },
      { label: "Cars through", value: s.exited },
      { label: "Incidents", value: `${strikesOf(s)}/${strikeLimit(s)}` },
      { label: "Stuck", value: stuckCars(s) },
    ],
    snapshot: () => snapshotOf(s),
    update(dt, input) {
      if (game.over) return;
      ui.noticeT = Math.max(0, ui.noticeT - dt);
      const p = input.pointer;
      if (p.clicked) {
        const hit = intersectionAt(s.grid, p.x, p.y);
        if (hit) {
          s.selected = hit;
          if (!toggleLight(s, hit[0], hit[1])) say("Light just changed - wait a moment");
        }
      }
      const pr = input.pressed;
      if (pr.left) moveSelection(s, 0, -1);
      if (pr.right) moveSelection(s, 0, 1);
      if (pr.up) moveSelection(s, -1, 0);
      if (pr.down) moveSelection(s, 1, 0);
      if (pr.action && !toggleLight(s, s.selected[0], s.selected[1])) say("Light just changed - wait a moment");
      const events = step(s, dt, random);
      for (const e of events) {
        if (e === "crash") { beep(100, 0.3, { type: "sawtooth" }); say("Crash! Wait for the box to clear before switching."); }
        else if (e === "delayed") { beep(220, 0.2); say("Ambulance delayed!"); }
        else if (e === "evServed") beep(880, 0.08);
      }
      const out = outcomeOf(s);
      if (out) game.over = out;
    },
    render(ctx) { drawFrame(ctx, s, ui, game); },
  };
  return game;
}

const ROAD_HALF = LANE_OFFSET + 8;

function drawFrame(ctx, s, ui, game) {
  const layout = layoutFor(s.grid);
  ctx.fillStyle = "#1c3a2a";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#2d3240";
  for (const y of layout.ys) ctx.fillRect(0, y - ROAD_HALF, W, ROAD_HALF * 2);
  for (const x of layout.xs) ctx.fillRect(x - ROAD_HALF, 0, ROAD_HALF * 2, H);
  ctx.fillStyle = "#8a93a8";
  for (const y of layout.ys) for (let x = 0; x < W; x += 24) ctx.fillRect(x, y - 1, 12, 2);
  for (const x of layout.xs) for (let y = 0; y < H; y += 24) ctx.fillRect(x - 1, y, 2, 12);

  for (let i = 0; i < layout.rows; i++) {
    for (let j = 0; j < layout.cols; j++) {
      const cx = layout.xs[j], cy = layout.ys[i], light = s.light[i][j];
      ctx.fillStyle = "#3a4152";
      ctx.fillRect(cx - BOX_HALF, cy - BOX_HALF, BOX_HALF * 2, BOX_HALF * 2);
      const h = isGreen(light, "H", s.t), v = isGreen(light, "V", s.t);
      ctx.fillStyle = h ? "#22c55e" : "#ef4444";
      ctx.fillRect(cx - BOX_HALF - 5, cy - BOX_HALF, 3, BOX_HALF * 2);
      ctx.fillRect(cx + BOX_HALF + 2, cy - BOX_HALF, 3, BOX_HALF * 2);
      ctx.fillStyle = v ? "#22c55e" : "#ef4444";
      ctx.fillRect(cx - BOX_HALF, cy - BOX_HALF - 5, BOX_HALF * 2, 3);
      ctx.fillRect(cx - BOX_HALF, cy + BOX_HALF + 2, BOX_HALF * 2, 3);
      if (s.selected[0] === i && s.selected[1] === j) {
        ctx.strokeStyle = "#facc15";
        ctx.lineWidth = 2;
        ctx.strokeRect(cx - BOX_HALF - 8, cy - BOX_HALF - 8, BOX_HALF * 2 + 16, BOX_HALF * 2 + 16);
        ctx.lineWidth = 1;
      }
    }
  }

  const flash = Math.floor(s.t * 4) % 2 === 0;
  for (const car of s.cars) {
    const lane = layout.lanes[car.lane];
    const along = lane.dir * car.p;
    const x = lane.axis === "H" ? along : lane.fixed, y = lane.axis === "H" ? lane.fixed : along;
    const w = lane.axis === "H" ? CAR_LEN : CAR_WID, h = lane.axis === "H" ? CAR_WID : CAR_LEN;
    ctx.fillStyle = car.crashed ? "#7c2d12" : car.ev ? (flash ? "#f8fafc" : "#ef4444") : `hsl(${car.hue} 60% 55%)`;
    roundRect(ctx, x - w / 2, y - h / 2, w, h, 2);
    ctx.fill();
    if (car.ev && !car.crashed) {
      ctx.strokeStyle = flash ? "#ef4444" : "#38bdf8";
      ctx.strokeRect(x - w / 2 - 2, y - h / 2 - 2, w + 4, h + 4);
    } else if (car.wait >= 10 && !car.crashed) {
      ctx.fillStyle = "#facc15";
      ctx.fillRect(x - 1, y - 1, 3, 3);
    }
  }
  if (ui.noticeT > 0) text(ctx, ui.notice, W / 2, H - 14, { size: 15, align: "center", color: "#fde68a" });
  void game;
}

export default { width: W, height: H, create };
