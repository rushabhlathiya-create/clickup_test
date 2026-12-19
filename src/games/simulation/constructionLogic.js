// Construction Simulator: pure rules. A side-view grid; level 0 is the ground row.
//   F foundation (level 0 only)  C column  B beam (light, long span)  S floor slab (adds floor area)
export const COLS = 25;
export const LEVELS = 18;
export const WARN_SECONDS = 1.5; // an unstable element collapses after this long
export const START_PAUSE = 2.5; // seconds between contracts

export const PIECES = {
  F: { label: "Foundation", cost: 20, mats: 2, weight: 1, cap: 90 },
  C: { label: "Column", cost: 15, mats: 1, weight: 1, cap: 36 },
  B: { label: "Beam", cost: 12, mats: 1, weight: 1, cap: 0 },
  S: { label: "Floor", cost: 25, mats: 2, weight: 2, cap: 0 },
};
export const PIECE_ORDER = ["F", "C", "B", "S", "X"]; // X = demolish
const SPAN = { B: 6, S: 4 }; // largest distance between two supports of a run (a run containing a floor uses 4)

export const CRANES = {
  standard: { label: "Standard crane", reach: 12, cooldown: 0.4, perLevel: 0.03, delivery: 12, period: 6, yard: 60, startMats: 30 },
  heavy: { label: "Heavy tower crane", reach: 17, cooldown: 0.7, perLevel: 0.05, delivery: 20, period: 6, yard: 100, startMats: 50 },
};
export const DIFFICULTY = { easy: { budget: 1.3, time: 1.3 }, normal: { budget: 1, time: 1 }, hard: { budget: 0.85, time: 0.8 } };
export const CONTRACTS = [
  { name: "Garden Shed", height: 2, area: 4, budget: 420, time: 100, base: 250 },
  { name: "Corner Shop", height: 3, area: 8, budget: 760, time: 140, base: 370 },
  { name: "Office Block", height: 5, area: 16, budget: 1500, time: 200, base: 490 },
  { name: "Apartment Tower", height: 8, area: 22, budget: 1900, time: 260, base: 610 },
  { name: "Skyscraper", height: 11, area: 30, budget: 3200, time: 330, base: 730 },
];

const at = (cells, x, l) => (x < 0 || x >= COLS || l < 0 || l >= LEVELS ? "." : cells[l * COLS + x]);
const index = (x, l) => l * COLS + x;

// Structural analysis of a cell array. Returns derived data without mutating anything.
export function analyse(cells) {
  const supported = new Array(cells.length).fill(false);
  const load = new Array(cells.length).fill(0);
  const runs = []; // { level, xs: [], supports: [], share }
  const runAt = new Map(); // cell index -> run

  for (let l = 0; l < LEVELS; l++) {
    // Columns first: they rest on any supported element below (including slabs).
    for (let x = 0; x < COLS; x++) {
      const c = cells[index(x, l)];
      if (c === "F") supported[index(x, l)] = l === 0;
      else if (c === "C") {
        const below = at(cells, x, l - 1);
        supported[index(x, l)] = l > 0 && below !== "." && supported[index(x, l - 1)];
      }
    }
    // Horizontal runs of beams/slabs.
    let x = 0;
    while (x < COLS) {
      const c = cells[index(x, l)];
      if (c !== "B" && c !== "S") { x++; continue; }
      const start = x;
      while (x < COLS && (cells[index(x, l)] === "B" || cells[index(x, l)] === "S")) x++;
      const xs = [];
      for (let k = start; k < x; k++) xs.push(k);
      const supports = l === 0 ? [] : xs.filter((k) => {
        const below = at(cells, k, l - 1);
        return (below === "C" || below === "F") && supported[index(k, l - 1)];
      });
      const span = xs.some((k) => cells[index(k, l)] === "S") ? SPAN.S : SPAN.B;
      for (const k of xs) {
        const left = supports.filter((s) => s <= k).pop();
        const right = supports.find((s) => s >= k);
        let ok = false;
        if (left !== undefined && right !== undefined) ok = right - left <= span || k - left <= 1 || right - k <= 1;
        else if (left !== undefined) ok = k - left <= 1;
        else if (right !== undefined) ok = right - k <= 1;
        supported[index(k, l)] = ok;
      }
      const run = { level: l, xs, supports, share: 0 };
      runs.push(run);
      for (const k of xs) runAt.set(index(k, l), run);
    }
  }

  // Loads from the top down.
  for (let l = LEVELS - 1; l >= 0; l--) {
    for (const run of runs.filter((r) => r.level === l)) {
      let total = 0;
      for (const k of run.xs) {
        if (!supported[index(k, l)]) continue;
        total += PIECES[cells[index(k, l)]].weight;
        if (at(cells, k, l + 1) === "C" && supported[index(k, l + 1)]) total += load[index(k, l + 1)];
      }
      run.share = run.supports.length ? total / run.supports.length : 0;
    }
    for (let x = 0; x < COLS; x++) {
      const c = cells[index(x, l)];
      if (c !== "C" && c !== "F") continue;
      if (!supported[index(x, l)]) continue;
      let sum = PIECES[c].weight;
      const above = at(cells, x, l + 1);
      if (above === "C" && supported[index(x, l + 1)]) sum += load[index(x, l + 1)];
      else if (above === "B" || above === "S") {
        const run = runAt.get(index(x, l + 1));
        if (run && run.supports.includes(x)) sum += run.share;
      }
      load[index(x, l)] = sum;
    }
  }

  const unstable = [];
  let maxUtil = 0, height = -1, area = 0;
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    if (c === ".") continue;
    if (!supported[i]) { unstable.push(i); continue; }
    const cap = PIECES[c].cap;
    if (cap && load[i] > cap) unstable.push(i);
    if (cap) maxUtil = Math.max(maxUtil, load[i] / cap);
    height = Math.max(height, Math.floor(i / COLS));
    if (c === "S") area++;
  }
  return { supported, load, unstable, maxUtil, height, area };
}

// 0..1: 1 when every load-bearing element stays under 60% of capacity.
export const qualityOf = (maxUtil) => Math.max(0, Math.min(1, (1 - maxUtil) / 0.4));

export function createProject({ crane = "standard", difficulty = "normal", contracts = 3 } = {}) {
  const count = Math.max(1, Math.min(CONTRACTS.length, Number(contracts) || 3));
  const s = {
    crane: CRANES[crane] ? crane : "standard",
    difficulty: DIFFICULTY[difficulty] ? difficulty : "normal",
    count,
    index: 0,
    results: [],
    failures: 0,
    points: 0,
    collapsed: 0,
  };
  startContract(s, 0);
  return s;
}

export function contractFor(s, i = s.index) {
  const d = DIFFICULTY[s.difficulty];
  const base = CONTRACTS[i];
  return { ...base, budget: Math.round(base.budget * d.budget), time: Math.round(base.time * d.time) };
}

export function startContract(s, i) {
  const crane = CRANES[s.crane];
  const contract = contractFor(s, i);
  s.index = i;
  s.cells = ".".repeat(COLS * LEVELS);
  s.money = contract.budget;
  s.timeLeft = contract.time;
  s.mats = crane.startMats;
  s.deliverIn = crane.period;
  s.craneCd = 0;
  s.pause = START_PAUSE;
  s.warn = {};
  s.derived = null;
  s.dirty = true;
  s.done = false;
}

const arr = (s) => Array.from(s.cells);

export function refresh(s) {
  const a = analyse(arr(s));
  s.derived = { unstable: a.unstable, maxUtil: a.maxUtil, height: a.height, area: a.area, load: a.load };
  s.dirty = false;
  return s.derived;
}

export const cellAt = (s, x, l) => at(s.cells, x, l);

function setCell(s, x, l, ch) {
  const i = index(x, l);
  s.cells = s.cells.slice(0, i) + ch + s.cells.slice(i + 1);
  s.dirty = true;
}

export function craneCooldown(s, level) {
  const c = CRANES[s.crane];
  return c.cooldown + c.perLevel * level;
}

// Place a piece ('F','C','B','S') or demolish ('X').
export function placeAt(s, piece, x, level) {
  if (s.done) return { ok: false, reason: "Contract finished" };
  if (s.pause > 0) return { ok: false, reason: "Contract starting..." };
  if (x < 0 || x >= COLS || level < 0 || level >= LEVELS) return { ok: false, reason: "Outside the site" };
  const current = at(s.cells, x, level);
  if (piece === "X") {
    if (current === ".") return { ok: false, reason: "Nothing to demolish" };
    s.money += Math.floor(PIECES[current].cost / 2);
    setCell(s, x, level, ".");
    s.craneCd = Math.max(s.craneCd, 0.2);
    return { ok: true };
  }
  const p = PIECES[piece];
  if (!p) return { ok: false, reason: "Unknown piece" };
  if (current !== ".") return { ok: false, reason: "Space taken" };
  if (level > CRANES[s.crane].reach) return { ok: false, reason: "Beyond crane reach" };
  if (piece === "F" && level !== 0) return { ok: false, reason: "Foundations go on the ground" };
  if (piece !== "F" && level === 0) return { ok: false, reason: "Pour a foundation first" };
  if (s.craneCd > 0) return { ok: false, reason: "Crane is busy" };
  if (s.money < p.cost) return { ok: false, reason: "Over budget" };
  if (s.mats < p.mats) return { ok: false, reason: "Waiting for material delivery" };
  s.money -= p.cost;
  s.mats -= p.mats;
  s.craneCd = craneCooldown(s, level);
  setCell(s, x, level, piece);
  return { ok: true };
}

// Advance timers, deliveries and collapses. Returns events: 'collapse' | 'timeout'.
export function step(s, dt) {
  const events = [];
  if (s.done) return events;
  if (s.pause > 0) {
    s.pause = Math.max(0, s.pause - dt);
    return events;
  }
  const crane = CRANES[s.crane];
  s.timeLeft -= dt;
  s.craneCd = Math.max(0, s.craneCd - dt);
  s.deliverIn -= dt;
  if (s.deliverIn <= 0) {
    s.deliverIn += crane.period;
    s.mats = Math.min(crane.yard, s.mats + crane.delivery);
  }
  if (s.dirty || !s.derived) refresh(s);
  const bad = new Set(s.derived.unstable);
  for (const k of Object.keys(s.warn)) if (!bad.has(Number(k))) delete s.warn[k];
  for (const i of bad) {
    s.warn[i] = (s.warn[i] ?? 0) + dt;
    if (s.warn[i] >= WARN_SECONDS) {
      s.cells = s.cells.slice(0, i) + "." + s.cells.slice(i + 1);
      delete s.warn[i];
      s.collapsed++;
      s.dirty = true;
      events.push("collapse");
    }
  }
  if (s.timeLeft <= 0) {
    s.timeLeft = 0;
    events.push("timeout");
    finishContract(s, false);
  }
  return events;
}

// Player asks for inspection. Returns { ok, reason, points }.
export function inspect(s) {
  if (s.done || s.pause > 0) return { ok: false, reason: "Nothing to inspect" };
  const d = s.derived && !s.dirty ? s.derived : refresh(s);
  const c = contractFor(s);
  if (d.unstable.length) return { ok: false, reason: "Structure is unstable" };
  if (d.height < c.height) return { ok: false, reason: `Needs height ${c.height} (now ${Math.max(0, d.height)})` };
  if (d.area < c.area) return { ok: false, reason: `Needs ${c.area} floor cells (now ${d.area})` };
  return { ok: true, points: finishContract(s, true) };
}

export function finishContract(s, success) {
  const c = contractFor(s);
  let points = 0;
  const quality = qualityOf(s.derived?.maxUtil ?? 0);
  if (success) {
    points = Math.round(c.base * (0.5 + 0.5 * quality)) + Math.round(200 * Math.max(0, s.timeLeft) / c.time) + Math.round(150 * Math.max(0, s.money) / c.budget);
    s.points += points;
  } else s.failures++;
  s.results.push({ name: c.name, success, points, quality: Math.round(quality * 100) });
  s.done = true;
  return points;
}

// Move on after a finished contract. Returns null while the run continues, otherwise { completed, summary }.
export function advance(s) {
  const gameOver = s.failures >= 2;
  if (gameOver) return { completed: false, summary: `Two contracts failed. ${s.points} points from ${s.results.filter((r) => r.success).length} finished builds.` };
  if (s.index + 1 >= s.count) {
    return { completed: s.failures === 0, summary: `${s.results.filter((r) => r.success).length}/${s.count} contracts delivered, ${s.points} points.` };
  }
  startContract(s, s.index + 1);
  return null;
}

export const scoreOf = (s) => s.points;

export function serialize(s) {
  const { derived, dirty, ...rest } = s;
  void derived; void dirty;
  return JSON.parse(JSON.stringify(rest));
}

const fin = (n) => typeof n === "number" && Number.isFinite(n);

// Validates untrusted saved data; returns null when it cannot be trusted (callers start a fresh project).
export function restore(saved) {
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return null;
  if (typeof saved.cells !== "string" || saved.cells.length !== COLS * LEVELS || !/^[.FCBS]+$/.test(saved.cells)) return null;
  if (typeof saved.crane !== "string" || !Object.hasOwn(CRANES, saved.crane)) return null;
  if (typeof saved.difficulty !== "string" || !Object.hasOwn(DIFFICULTY, saved.difficulty)) return null;
  if (!Number.isInteger(saved.count) || !Number.isInteger(saved.index)) return null;
  if (saved.index < 0 || saved.index >= saved.count || saved.count > CONTRACTS.length) return null;
  for (const k of ["money", "timeLeft", "mats", "deliverIn", "craneCd", "pause", "points", "failures", "collapsed"]) if (!fin(saved[k])) return null;
  if (saved.warn !== undefined && (saved.warn === null || typeof saved.warn !== "object" || Array.isArray(saved.warn))) return null;
  const warn = {};
  for (const [k, v] of Object.entries(saved.warn ?? {})) if (Number.isInteger(Number(k)) && fin(v)) warn[k] = v;
  const results = Array.isArray(saved.results)
    ? saved.results.filter((r) => r && typeof r === "object").map((r) => ({ name: String(r.name ?? ""), success: !!r.success, points: fin(r.points) ? r.points : 0, quality: fin(r.quality) ? r.quality : 0 }))
    : [];
  if (saved.done && !results.length) return null; // the finished-contract banner reads the last result
  return { ...saved, warn, results, done: !!saved.done, derived: null, dirty: true };
}
