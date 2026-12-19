// Traffic Management Simulator: pure simulation. Cars drive straight through a grid of two-way roads;
// the player decides which axis is green at every intersection.
export const W = 800;
export const H = 480;
export const LANE_OFFSET = 9;
export const BOX_HALF = 16; // half size of an intersection box
export const STOP_DIST = 20; // stop line distance from the intersection centre
export const CAR_LEN = 16;
export const CAR_WID = 8;
export const MAX_SPEED = 70;
export const ACCEL = 110;
export const PLAN_BRAKE = 140; // deceleration cars plan with
export const HARD_BRAKE = 300; // physical limit; closer than this and a car cannot stop
export const MIN_GAP = 6;
export const CLEAR_TIME = 0.4; // all-red time after a switch
export const TOGGLE_COOLDOWN = 1;
export const AUTO_CYCLE = 12; // seconds between automatic switches in assist mode
export const MANUAL_HOLD = 14; // assist mode leaves a manually set light alone for this long
export const EV_WAIT_LIMIT = 8; // seconds an emergency vehicle may wait at a red
export const STUCK_AFTER = 18; // a car waiting this long counts towards gridlock

export const GRIDS = { "2x2": { cols: 2, rows: 2 }, "3x2": { cols: 3, rows: 2 }, "3x3": { cols: 3, rows: 3 } };
// spawnGap: mean seconds between cars per entry lane; strikes: accidents + delayed ambulances before the run ends.
export const TRAFFIC = {
  light: { spawnGap: 5.2, strikes: 5, stuckLimit: 9 },
  normal: { spawnGap: 3.8, strikes: 4, stuckLimit: 8 },
  heavy: { spawnGap: 2.8, strikes: 3, stuckLimit: 7 },
};

export function buildLayout(grid = "3x2") {
  const { cols, rows } = GRIDS[grid] ?? GRIDS["3x2"];
  const xs = Array.from({ length: cols }, (_, j) => Math.round((W * (j + 1)) / (cols + 1)));
  const ys = Array.from({ length: rows }, (_, i) => Math.round(54 + ((H - 54) * (i + 1)) / (rows + 1)));
  const lanes = [];
  for (let i = 0; i < rows; i++) {
    for (const dir of [1, -1]) {
      const cs = xs.map((x, j) => ({ p: dir * x, row: i, col: j })).sort((a, b) => a.p - b.p);
      lanes.push({ id: lanes.length, axis: "H", dir, fixed: ys[i] + dir * LANE_OFFSET, length: W, crossings: cs });
    }
  }
  for (let j = 0; j < cols; j++) {
    for (const dir of [1, -1]) {
      const cs = ys.map((y, i) => ({ p: dir * y, row: i, col: j })).sort((a, b) => a.p - b.p);
      lanes.push({ id: lanes.length, axis: "V", dir, fixed: xs[j] - dir * LANE_OFFSET, length: H, crossings: cs });
    }
  }
  return { cols, rows, xs, ys, lanes };
}

const layoutCache = new Map();
export const layoutFor = (grid) => {
  if (!layoutCache.has(grid)) layoutCache.set(grid, buildLayout(grid));
  return layoutCache.get(grid);
};

export function createState({ grid = "3x2", traffic = "normal", lights = "assist", duration = 90, emergency = true, random = Math.random } = {}) {
  const layout = layoutFor(grid);
  const lightGrid = Array.from({ length: layout.rows }, (_, i) =>
    Array.from({ length: layout.cols }, (_, j) => ({ green: (i + j) % 2 === 0 ? "H" : "V", clearUntil: 0, lastChange: 0, manualAt: -99 }))
  );
  const conf = TRAFFIC[traffic] ?? TRAFFIC.normal;
  return {
    grid, traffic, lights: lights === "manual" ? "manual" : "assist", duration: Number(duration) || 90, emergency: emergency !== false,
    t: 0, cars: [], light: lightGrid, nextId: 1,
    spawnIn: layout.lanes.map(() => random() * conf.spawnGap),
    nextEv: 14 + random() * 8,
    exited: 0, evServed: 0, evDelayed: 0, accidents: 0, totalWait: 0,     selected: [0, 0],
  };
}

// --- light control -------------------------------------------------------------------------------
export const isGreen = (light, axis, t) => light.green === axis && t >= light.clearUntil;

export function toggleLight(s, row, col, manual = true) {
  const light = s.light[row]?.[col];
  if (!light) return false;
  if (s.t - light.lastChange < TOGGLE_COOLDOWN) return false;
  light.green = light.green === "H" ? "V" : "H";
  light.lastChange = s.t;
  light.clearUntil = s.t + CLEAR_TIME;
  if (manual) light.manualAt = s.t;
  return true;
}

// --- geometry ------------------------------------------------------------------------------------
const lanePos = (lane, car) => (lane.axis === "H" ? { x: lane.dir * car.p, y: lane.fixed } : { x: lane.fixed, y: lane.dir * car.p });
export function carRect(lane, car) {
  const { x, y } = lanePos(lane, car);
  return lane.axis === "H" ? { x: x - CAR_LEN / 2, y: y - CAR_WID / 2, w: CAR_LEN, h: CAR_WID } : { x: x - CAR_WID / 2, y: y - CAR_LEN / 2, w: CAR_WID, h: CAR_LEN };
}
const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
export const boxRect = (layout, row, col) => ({ x: layout.xs[col] - BOX_HALF, y: layout.ys[row] - BOX_HALF, w: BOX_HALF * 2, h: BOX_HALF * 2 });

export function spawnCar(s, laneId, emergency = false) {
  const layout = layoutFor(s.grid);
  const lane = layout.lanes[laneId];
  const startP = lane.dir > 0 ? -CAR_LEN : -(lane.length + CAR_LEN);
  const nearest = s.cars.filter((c) => c.lane === laneId).reduce((m, c) => Math.min(m, c.p), Infinity);
  if (nearest - CAR_LEN / 2 < startP + CAR_LEN / 2 + MIN_GAP + 4) return null;
  const car = { id: s.nextId++, lane: laneId, p: startP, v: MAX_SPEED * 0.8, ev: emergency, wait: 0, wreck: 0, crashed: false, delayed: false, hue: (s.nextId * 47) % 360 };
  s.cars.push(car);
  return car;
}

const stoppedFor = (lane, light, t) => !isGreen(light, lane.axis, t);

// One simulation step. random is only used for spawning.
export function step(s, dt, random = Math.random) {
  const layout = layoutFor(s.grid);
  const conf = TRAFFIC[s.traffic] ?? TRAFFIC.normal;
  s.t += dt;
  const events = [];

  if (s.lights === "assist") {
    for (let i = 0; i < layout.rows; i++) {
      for (let j = 0; j < layout.cols; j++) {
        const l = s.light[i][j];
        if (s.t - l.lastChange >= AUTO_CYCLE && s.t - l.manualAt >= MANUAL_HOLD) toggleLight(s, i, j, false);
      }
    }
  }

  layout.lanes.forEach((lane, id) => {
    s.spawnIn[id] -= dt;
    if (s.spawnIn[id] <= 0 && spawnCar(s, id)) s.spawnIn[id] = conf.spawnGap * (0.5 + random());
    else if (s.spawnIn[id] <= 0) s.spawnIn[id] = 0.5;
  });
  if (s.emergency) {
    s.nextEv -= dt;
    if (s.nextEv <= 0) {
      const id = Math.floor(random() * layout.lanes.length);
      if (spawnCar(s, id, true)) {
        s.nextEv = 16 + random() * 12;
        events.push("ev");
      } else s.nextEv = 1;
    }
  }

  const wreckInBox = (row, col) => {
    const box = boxRect(layout, row, col);
    return s.cars.some((c) => c.crashed && overlap(box, carRect(layout.lanes[c.lane], c)));
  };

  for (const lane of layout.lanes) {
    const cars = s.cars.filter((c) => c.lane === lane.id).sort((a, b) => b.p - a.p);
    for (let k = 0; k < cars.length; k++) {
      const car = cars[k];
      if (car.crashed) {
        car.v = 0;
        car.wreck -= dt;
        continue;
      }
      const leader = k > 0 ? cars[k - 1] : null;
      const vmax = MAX_SPEED * (car.ev ? 1.4 : 1);
      let target = vmax;
      if (leader) {
        const gap = leader.p - CAR_LEN / 2 - (car.p + CAR_LEN / 2) - MIN_GAP;
        target = Math.min(target, Math.sqrt(Math.max(0, 2 * PLAN_BRAKE * gap)));
      }
      const front = car.p + CAR_LEN / 2;
      for (const cross of lane.crossings) {
        const stopLine = cross.p - STOP_DIST;
        if (front > stopLine + 2.5) continue; // already past this stop line
        const dist = stopLine - front;
        const light = s.light[cross.row][cross.col];
        const roomBeyond = !leader || leader.p - CAR_LEN / 2 > cross.p + BOX_HALF + CAR_LEN + 2;
        const mustStop = stoppedFor(lane, light, s.t) || !roomBeyond || wreckInBox(cross.row, cross.col);
        const canStop = car.v < 12 || dist > (car.v * car.v) / (2 * HARD_BRAKE);
        if (mustStop && canStop) target = Math.min(target, Math.sqrt(Math.max(0, 2 * PLAN_BRAKE * dist)));
        break; // only the nearest unpassed crossing matters
      }
      car.v = target < car.v ? Math.max(target, car.v - HARD_BRAKE * dt) : Math.min(target, car.v + ACCEL * dt);
      car.p += car.v * dt;
      if (leader) car.p = Math.min(car.p, leader.p - CAR_LEN / 2 - CAR_LEN / 2 - 1);
      if (car.v < 2) {
        car.wait += dt;
        s.totalWait += dt;
      } else car.wait = 0;
      if (car.ev && car.wait > EV_WAIT_LIMIT && !car.delayed) {
        car.delayed = true;
        s.evDelayed++;
        events.push("delayed");
      }
    }
  }

  // Cars that left the map.
  s.cars = s.cars.filter((c) => {
    const lane = layout.lanes[c.lane];
    if (c.crashed) return c.wreck > 0;
    if (c.p > (lane.dir > 0 ? lane.length : 0) + CAR_LEN) {
      s.exited++;
      if (c.ev) {
        if (!c.delayed) s.evServed++;
        events.push("evServed");
      }
      return false;
    }
    return true;
  });

  // Collisions between cars of crossing roads (same-lane overlap is prevented by following).
  const live = s.cars.filter((c) => !c.crashed);
  for (let a = 0; a < live.length; a++) {
    for (let b = a + 1; b < live.length; b++) {
      const la = layout.lanes[live[a].lane], lb = layout.lanes[live[b].lane];
      if (la.axis === lb.axis) continue;
      if (overlap(carRect(la, live[a]), carRect(lb, live[b]))) {
        live[a].wreck = live[b].wreck = 7;
        live[a].crashed = live[b].crashed = true;
        live[a].v = live[b].v = 0;
        s.accidents++;
        events.push("crash");
      }
    }
  }
  return events;
}

export const strikesOf = (s) => s.accidents + s.evDelayed;
export const strikeLimit = (s) => (TRAFFIC[s.traffic] ?? TRAFFIC.normal).strikes;
export const stuckCars = (s) => s.cars.filter((c) => !c.crashed && c.wait >= STUCK_AFTER).length;
export const isGridlocked = (s) => stuckCars(s) >= (TRAFFIC[s.traffic] ?? TRAFFIC.normal).stuckLimit;

export function scoreOf(s) {
  return Math.max(0, s.exited * 10 + s.evServed * 50 - Math.round(s.totalWait * 0.2) - s.evDelayed * 30 - s.accidents * 100);
}

// null while running, otherwise { completed, summary }.
export function outcomeOf(s) {
  if (strikesOf(s) >= strikeLimit(s)) return { completed: false, summary: `Too many incidents (${s.accidents} crashes, ${s.evDelayed} delayed ambulances). ${s.exited} cars got through.` };
  if (isGridlocked(s)) return { completed: false, summary: `Gridlock after ${Math.round(s.t)} s with ${s.exited} cars through.` };
  if (s.t >= s.duration) return { completed: true, summary: `Shift complete: ${s.exited} cars through, ${s.evServed} ambulances on time, ${s.accidents} crashes.` };
  return null;
}

const fin = (n) => typeof n === "number" && Number.isFinite(n);

// Validates untrusted saved data; returns the state or null when it cannot be trusted.
export function restoreState(saved) {
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return null;
  if (typeof saved.grid !== "string" || !Object.hasOwn(GRIDS, saved.grid)) return null;
  const layout = layoutFor(saved.grid);
  if (typeof saved.traffic !== "string" || !Object.hasOwn(TRAFFIC, saved.traffic)) return null;
  if (!fin(saved.duration) || saved.duration < 30 || saved.duration > 300 || !fin(saved.t) || saved.t < 0) return null;
  for (const k of ["nextEv", "exited", "evServed", "evDelayed", "accidents", "totalWait"]) if (!fin(saved[k])) return null;
  if (!Number.isInteger(saved.nextId) || saved.nextId < 1) return null;
  if (!Array.isArray(saved.light) || saved.light.length !== layout.rows) return null;
  for (const row of saved.light) {
    if (!Array.isArray(row) || row.length !== layout.cols) return null;
    for (const l of row) {
      if (!l || typeof l !== "object" || (l.green !== "H" && l.green !== "V")) return null;
      if (!fin(l.clearUntil) || !fin(l.lastChange) || !fin(l.manualAt)) return null;
    }
  }
  if (!Array.isArray(saved.spawnIn) || saved.spawnIn.length !== layout.lanes.length || !saved.spawnIn.every(fin)) return null;
  if (!Array.isArray(saved.cars) || saved.cars.length > 500) return null;
  for (const c of saved.cars) {
    if (!c || typeof c !== "object" || !Number.isInteger(c.lane) || c.lane < 0 || c.lane >= layout.lanes.length) return null;
    if (!fin(c.p) || !fin(c.v) || !fin(c.wait) || !fin(c.wreck)) return null;
  }
  if (!Array.isArray(saved.selected) || saved.selected.length !== 2 || !Number.isInteger(saved.selected[0]) || !Number.isInteger(saved.selected[1])) return null;
  if (saved.selected[0] < 0 || saved.selected[0] >= layout.rows || saved.selected[1] < 0 || saved.selected[1] >= layout.cols) return null;
  return { ...saved, lights: saved.lights === "manual" ? "manual" : "assist", emergency: saved.emergency !== false };
}

export function snapshotOf(s) {
  return JSON.parse(JSON.stringify(s));
}

// Selection helpers for the keyboard: move the selected intersection within the grid.
export function moveSelection(s, dRow, dCol) {
  const layout = layoutFor(s.grid);
  s.selected = [Math.max(0, Math.min(layout.rows - 1, s.selected[0] + dRow)), Math.max(0, Math.min(layout.cols - 1, s.selected[1] + dCol))];
}

// Intersection under a logical point, or null.
export function intersectionAt(grid, x, y, slack = 10) {
  const layout = layoutFor(grid);
  for (let i = 0; i < layout.rows; i++) {
    for (let j = 0; j < layout.cols; j++) {
      if (Math.abs(x - layout.xs[j]) <= BOX_HALF + slack && Math.abs(y - layout.ys[i]) <= BOX_HALF + slack) return [i, j];
    }
  }
  return null;
}
