// City Building Simulator: pure rules (no DOM). Tiles are single characters in a flat array.
//   '.' empty  '~' water  'r' road  'b' bridge (road over water)  'h' house  's' shop  'f' factory  'p' power plant  'k' park
export const SIZES = { small: { cols: 20, rows: 16 }, medium: { cols: 25, rows: 20 }, large: { cols: 30, rows: 24 } };
export const DIFFICULTY = {
  easy: { budget: 2600, targetPop: 200 },
  normal: { budget: 1900, targetPop: 400 },
  hard: { budget: 1300, targetPop: 650 },
};
export const SECONDS_PER_YEAR = 10;
export const MONTHS_PER_YEAR = 12;
export const BRIDGE_COST = 30;

// cost = build price, upkeep = per month, jobs/power as described by the evaluate() rules.
export const TOOLS = {
  road: { label: "Road", tile: "r", cost: 10, upkeep: 0.4 },
  house: { label: "House", tile: "h", cost: 50, upkeep: 0.3 },
  shop: { label: "Shop", tile: "s", cost: 90, upkeep: 1.5 },
  factory: { label: "Factory", tile: "f", cost: 140, upkeep: 3 },
  power: { label: "Power plant", tile: "p", cost: 280, upkeep: 10 },
  park: { label: "Park", tile: "k", cost: 60, upkeep: 1 },
  bulldoze: { label: "Bulldoze", tile: ".", cost: 0, upkeep: 0 },
};
export const TOOL_ORDER = ["road", "house", "shop", "factory", "power", "park", "bulldoze"];
const TILE_COST = { r: 10, b: BRIDGE_COST, h: 50, s: 90, f: 140, p: 280, k: 60 };
const TILE_UPKEEP = { r: 0.4, b: 0.8, h: 0.3, s: 1.5, f: 3, p: 10, k: 1 };
const JOBS = { s: 6, f: 14 };
const DEMAND = { h: 1, s: 2, f: 4 };
const PLANT_OUTPUT = 60;
const HOUSE_CAPACITY = 4;

const idx = (city, x, y) => y * city.cols + x;
export const inBounds = (city, x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < city.cols && y < city.rows;
export const tileAt = (city, x, y) => (inBounds(city, x, y) ? city.tiles[idx(city, x, y)] : null);
const isRoad = (t) => t === "r" || t === "b";

export function generateTerrain(cols, rows, terrain, random) {
  const tiles = new Array(cols * rows).fill(".");
  if (terrain === "river") {
    let x = cols * (0.3 + random() * 0.4);
    for (let y = 0; y < rows; y++) {
      x = Math.min(cols - 3, Math.max(2, x + (random() - 0.5) * 1.8));
      const cx = Math.round(x);
      tiles[y * cols + cx] = "~";
      tiles[y * cols + cx + 1] = "~";
    }
  } else if (terrain === "lakes") {
    const lakes = 2 + Math.floor(random() * 2);
    for (let i = 0; i < lakes; i++) {
      const cx = 3 + random() * (cols - 6), cy = 3 + random() * (rows - 6), r = 1.8 + random() * 1.6;
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) tiles[y * cols + x] = "~";
    }
  }
  return tiles;
}

export function createCity({ size = "medium", terrain = "plains", difficulty = "normal", years = 15, random = Math.random } = {}) {
  const dims = SIZES[size] ?? SIZES.medium;
  const diff = DIFFICULTY[difficulty] ?? DIFFICULTY.normal;
  return {
    cols: dims.cols,
    rows: dims.rows,
    tiles: generateTerrain(dims.cols, dims.rows, terrain, random),
    budget: diff.budget,
    targetPop: diff.targetPop,
    years: Math.max(1, Math.round(years)),
    month: 0,
    pop: 0,
    happiness: 55,
    tax: 9,
    event: null, // { kind: 'boom' | 'recession', monthsLeft }
    reachedTarget: false,
    bankruptMonths: 0,
    lastIncome: 0,
  };
}

// Attempt to build/bulldoze. Mutates the city only when ok.
export function place(city, tool, x, y) {
  if (!inBounds(city, x, y)) return { ok: false, reason: "Outside the map" };
  const def = TOOLS[tool];
  if (!def) return { ok: false, reason: "Unknown tool" };
  const i = idx(city, x, y);
  const tile = city.tiles[i];
  if (tool === "bulldoze") {
    if (tile === "." || tile === "~") return { ok: false, reason: "Nothing to remove" };
    city.budget += Math.floor(TILE_COST[tile] / 2);
    city.tiles[i] = tile === "b" ? "~" : ".";
    return { ok: true, cost: -Math.floor(TILE_COST[tile] / 2) };
  }
  const onWater = tile === "~" && tool === "road";
  if (tile !== "." && !onWater) return { ok: false, reason: tile === "~" ? "Only roads can cross water" : "Tile occupied" };
  const cost = onWater ? BRIDGE_COST : def.cost;
  if (city.budget < cost) return { ok: false, reason: "Not enough budget" };
  city.budget -= cost;
  city.tiles[i] = onWater ? "b" : def.tile;
  return { ok: true, cost };
}

const near = (city, x, y, radius, pred) => {
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > radius * radius) continue;
      const t = tileAt(city, x + dx, y + dy);
      if (t && pred(t)) return true;
    }
  }
  return false;
};
const hasRoadNeighbour = (city, x, y) => isRoad(tileAt(city, x + 1, y)) || isRoad(tileAt(city, x - 1, y)) || isRoad(tileAt(city, x, y + 1)) || isRoad(tileAt(city, x, y - 1));

// Derives all statistics from the tile layout (pure, deterministic).
export function evaluate(city) {
  const counts = { h: 0, s: 0, f: 0, p: 0, k: 0, r: 0, b: 0 };
  const connected = { h: 0, s: 0, f: 0, p: 0 };
  const disconnected = [];
  let upkeep = 0;
  const connectedHouses = [];
  for (let y = 0; y < city.rows; y++) {
    for (let x = 0; x < city.cols; x++) {
      const t = city.tiles[idx(city, x, y)];
      if (!TILE_UPKEEP[t]) continue;
      counts[t]++;
      upkeep += TILE_UPKEEP[t];
      if (t in connected) {
        if (hasRoadNeighbour(city, x, y)) {
          connected[t]++;
          if (t === "h") connectedHouses.push([x, y]);
        } else disconnected.push([x, y]);
      }
    }
  }
  const supply = connected.p * PLANT_OUTPUT;
  const demand = connected.h * DEMAND.h + connected.s * DEMAND.s + connected.f * DEMAND.f;
  const powerRatio = demand === 0 ? 1 : Math.min(1, supply / demand);
  const jobs = Math.floor((connected.s * JOBS.s + connected.f * JOBS.f) * powerRatio);
  const capacity = connected.h * HOUSE_CAPACITY;
  let park = 0, shop = 0, smog = 0;
  for (const [x, y] of connectedHouses) {
    if (near(city, x, y, 4, (t) => t === "k")) park++;
    if (near(city, x, y, 6, (t) => t === "s")) shop++;
    if (near(city, x, y, 3, (t) => t === "f")) smog++;
  }
  const n = connectedHouses.length || 1;
  return { counts, connected, disconnected, upkeep, supply, demand, powerRatio, jobs, capacity, parkCoverage: park / n, shopCoverage: shop / n, pollution: smog / n };
}

export function happinessOf(city, stats) {
  const pop = Math.floor(city.pop);
  const unemployment = pop > 0 ? 1 - Math.min(pop, stats.jobs) / pop : 0;
  let h = 55 + 18 * stats.parkCoverage + 10 * stats.shopCoverage - 25 * stats.pollution - 30 * unemployment - 25 * (1 - stats.powerRatio) - (city.tax - 9) * 1.5;
  return Math.max(0, Math.min(100, Math.round(h)));
}

export function monthlyIncome(city, stats) {
  const pop = Math.floor(city.pop);
  const employed = Math.min(pop, stats.jobs);
  const taxFactor = city.tax / 9;
  const taxes = (employed * 2.4 + (pop - employed) * 0.8) * taxFactor;
  const shopSales = stats.connected.s * Math.min(1, pop / (Math.max(1, stats.connected.s) * 8)) * 8 * stats.powerRatio;
  const exports = stats.connected.f * 14 * stats.powerRatio;
  const mult = city.event?.kind === "boom" ? 1.25 : city.event?.kind === "recession" ? 0.7 : 1;
  return (taxes + shopSales + exports) * mult;
}

// Advance one month. Returns nothing; sets reachedTarget / bankruptMonths. Uses random only for events.
export function tickMonth(city, random) {
  const stats = evaluate(city);
  city.happiness = happinessOf(city, stats);
  const income = monthlyIncome(city, stats);
  city.lastIncome = income - stats.upkeep;
  city.budget += income - stats.upkeep;

  const satisfaction = Math.max(0, Math.min(1, (city.happiness - 30) / 40));
  const jobFactor = city.pop < 1 || stats.jobs >= city.pop ? 1 : 0.5 + 0.5 * (stats.jobs / city.pop);
  const target = stats.capacity * satisfaction * jobFactor;
  if (city.pop < target) city.pop = Math.min(target, city.pop + Math.max(1, city.pop * 0.07));
  else city.pop = Math.max(Math.min(city.pop, stats.capacity), city.pop - (city.pop - target) * 0.12);
  if (stats.capacity === 0) city.pop = Math.max(0, city.pop - 2);

  if (city.event) {
    city.event.monthsLeft--;
    if (city.event.monthsLeft <= 0) city.event = null;
  } else if (random() < 0.02) {
    city.event = { kind: random() < 0.5 ? "boom" : "recession", monthsLeft: 6 };
  }

  city.bankruptMonths = city.budget < 0 ? city.bankruptMonths + 1 : 0;
  if (Math.floor(city.pop) >= city.targetPop) city.reachedTarget = true;
  city.month++;
}

export const totalMonths = (city) => city.years * MONTHS_PER_YEAR;
export const isBankrupt = (city) => city.bankruptMonths >= 6;
export const isFinished = (city) => city.month >= totalMonths(city);

export function scoreOf(city) {
  return Math.floor(Math.floor(city.pop) * (0.5 + city.happiness / 100)) + Math.min(200, Math.floor(Math.max(0, city.budget) / 50));
}

export function summaryOf(city) {
  if (isBankrupt(city)) return `Bankrupt in year ${Math.floor(city.month / MONTHS_PER_YEAR) + 1}. Population ${Math.floor(city.pop)}.`;
  const goal = city.reachedTarget ? `Target of ${city.targetPop} reached!` : `Target of ${city.targetPop} not reached.`;
  return `${city.years} years done: ${Math.floor(city.pop)} residents, ${city.happiness}% happy. ${goal}`;
}

export function serialize(city) {
  return { ...city, tiles: city.tiles.join(""), event: city.event ? { ...city.event } : null };
}

const num = (n, lo, hi) => typeof n === "number" && Number.isFinite(n) && n >= lo && n <= hi;

// Validates untrusted saved data; returns null when it cannot be trusted (callers start a fresh city).
export function restore(saved) {
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return null;
  if (!Object.values(SIZES).some((d) => d.cols === saved.cols && d.rows === saved.rows)) return null;
  if (typeof saved.tiles !== "string" || saved.tiles.length !== saved.cols * saved.rows || !/^[.~rbhsfpk]+$/.test(saved.tiles)) return null;
  if (!num(saved.years, 1, 100) || !Number.isInteger(saved.years)) return null;
  if (!Number.isInteger(saved.month) || !num(saved.month, 0, saved.years * MONTHS_PER_YEAR)) return null;
  if (!num(saved.pop, 0, 1e6) || !num(saved.budget, -1e7, 1e9) || !num(saved.tax, 0, 20) || !num(saved.targetPop, 1, 1e6)) return null;
  if (!num(saved.happiness ?? 55, 0, 100) || !num(saved.bankruptMonths ?? 0, 0, 1e4) || !num(saved.lastIncome ?? 0, -1e9, 1e9)) return null;
  let event = null;
  if (saved.event) {
    if (typeof saved.event !== "object" || (saved.event.kind !== "boom" && saved.event.kind !== "recession") || !num(saved.event.monthsLeft, 1, 100)) return null;
    event = { kind: saved.event.kind, monthsLeft: saved.event.monthsLeft };
  }
  return { ...saved, happiness: saved.happiness ?? 55, bankruptMonths: saved.bankruptMonths ?? 0, lastIncome: saved.lastIncome ?? 0, reachedTarget: !!saved.reachedTarget, tiles: Array.from(saved.tiles), event };
}
