import { createRandom } from "../../platform/random.js";

// Business Management Simulator: pure turn-based rules. State is plain JSON; every action returns a new state.
export const DEPARTMENTS = {
  rd: { label: "R&D engineers", salary: 5200 },
  sales: { label: "Sales reps", salary: 4200 },
  ops: { label: "Operations", salary: 3600 },
};
export const HIRE_FEE = 2000;
export const SEVERANCE = 1500;
export const MAX_STAFF = 20;
export const OVERHEAD = 8000;
export const OVERHEAD_PER_HEAD = 1200;
export const CREDIT_LIMIT = -25000;
export const MAX_MARKETING = 30000;

// refPrice: price at which demand is "average"; caps are units one head can handle per quarter.
export const INDUSTRIES = {
  software: { label: "Software", refPrice: 80, unitCost: 12, market: 3200, growth: 0.07, salesCap: 420, opsCap: 1000, rdGain: 1.4 },
  hardware: { label: "Hardware", refPrice: 220, unitCost: 120, market: 2600, growth: 0.05, salesCap: 230, opsCap: 330, rdGain: 1.0 },
  consumer: { label: "Consumer goods", refPrice: 50, unitCost: 26, market: 12500, growth: 0.05, salesCap: 700, opsCap: 1000, rdGain: 0.7 },
};
export const LEVELS = {
  easy: { goal: 600000, rivals: 2, rivalSkill: 1.2, startCash: 180000 },
  normal: { goal: 1000000, rivals: 2, rivalSkill: 2, startCash: 150000 },
  hard: { goal: 1500000, rivals: 3, rivalSkill: 2.8, startCash: 130000 },
};
export const PROJECTS = {
  polish: { label: "Bug fixes & polish", costPerQuarter: 3000, points: 6, quality: 4 },
  feature: { label: "Major feature", costPerQuarter: 10000, points: 18, quality: 10 },
  platform: { label: "Next-generation platform", costPerQuarter: 24000, points: 45, quality: 24 },
};
const RD_POINTS_PER_HEAD = 3;
const OUTSIDE_OPTION = 1;

export function createCompany({ industry = "software", difficulty = "normal", quarters = 12, seed = (Date.now() >>> 0) } = {}) {
  const ind = INDUSTRIES[industry] ? industry : "software";
  const lvl = LEVELS[difficulty] ? difficulty : "normal";
  const L = LEVELS[lvl], I = INDUSTRIES[ind];
  const rivals = Array.from({ length: L.rivals }, (_, i) => ({ name: ["Apex Corp", "Nimbus", "Orion Labs"][i], quality: 42 + i * 3, price: I.refPrice * (1.0 + 0.05 * i), brand: 0.6 + 0.2 * i }));
  return {
    industry: ind,
    difficulty: lvl,
    quarters: Math.max(4, Math.round(quarters)),
    seed: seed >>> 0,
    quarter: 0, // completed quarters
    cash: L.startCash,
    staff: { rd: 2, sales: 1, ops: 2 },
    quality: 40,
    brand: 0.3,
    price: I.refPrice,
    marketing: 5000,
    project: null, // { id, progress }
    rivals,
    history: [],
    log: ["Welcome! Set prices, hire a team and end the quarter to see results."],
    over: null, // { completed, summary }
  };
}

const isNum = (n, lo = -1e12, hi = 1e12) => typeof n === "number" && Number.isFinite(n) && n >= lo && n <= hi;
const isObj = (o) => !!o && typeof o === "object" && !Array.isArray(o);

// Validates untrusted saved data; returns the company or null when it cannot be trusted.
export function restoreCompany(saved) {
  if (!isObj(saved)) return null;
  if (typeof saved.industry !== "string" || !Object.hasOwn(INDUSTRIES, saved.industry)) return null;
  if (typeof saved.difficulty !== "string" || !Object.hasOwn(LEVELS, saved.difficulty)) return null;
  if (!isNum(saved.quarters, 4, 1000) || !isNum(saved.quarter, 0, saved.quarters) || !isNum(saved.seed, 0, 2 ** 32)) return null;
  if (!["cash", "quality", "brand", "price", "marketing"].every((k) => isNum(saved[k]))) return null;
  if (!isObj(saved.staff) || !Object.keys(DEPARTMENTS).every((d) => isNum(saved.staff[d], 0, MAX_STAFF))) return null;
  if (saved.project != null && !(isObj(saved.project) && Object.hasOwn(PROJECTS, saved.project.id) && isNum(saved.project.progress, 0))) return null;
  if (!Array.isArray(saved.rivals) || !saved.rivals.every((r) => isObj(r) && isNum(r.quality) && isNum(r.price, 0.01) && isNum(r.brand))) return null;
  if (!Array.isArray(saved.history) || !saved.history.every((h) => isObj(h) && ["profit", "cash", "valuation"].every((k) => isNum(h[k])))) return null;
  if (!Array.isArray(saved.log) || !saved.log.every((l) => typeof l === "string")) return null;
  if (saved.over != null && (!isObj(saved.over) || typeof saved.over.summary !== "string")) return null;
  return clone({ ...saved, project: saved.project ?? null, over: saved.over ?? null });
}

const clone = (s) => JSON.parse(JSON.stringify(s));
const marketSize = (s, quarter = s.quarter) => INDUSTRIES[s.industry].market * (1 + INDUSTRIES[s.industry].growth) ** quarter;
const attractiveness = (quality, price, brand, ref) => (Math.max(1, quality) / 50) ** 1.6 * (1 + 0.4 * brand) / (price / ref) ** 2.2;

export const headcount = (s) => s.staff.rd + s.staff.sales + s.staff.ops;
export const salaryBill = (s) => Object.entries(s.staff).reduce((sum, [d, n]) => sum + n * DEPARTMENTS[d].salary, 0);

// Projected outcome for the next quarter with the current decisions (no random events, rivals as they are now).
export function forecast(s, { unitCostMult = 1, marketMult = 1 } = {}) {
  const I = INDUSTRIES[s.industry];
  const mine = attractiveness(s.quality, s.price, s.brand, I.refPrice);
  const rivalsA = s.rivals.map((r) => attractiveness(r.quality, r.price, r.brand, I.refPrice));
  const total = mine + rivalsA.reduce((a, b) => a + b, 0);
  const marketTotal = marketSize(s) * marketMult * (total / (total + OUTSIDE_OPTION));
  const share = mine / total;
  const demand = Math.floor(marketTotal * share);
  const capacitySales = s.staff.sales * I.salesCap;
  const capacityOps = s.staff.ops * I.opsCap;
  const units = Math.max(0, Math.min(demand, capacitySales, capacityOps));
  const revenue = units * s.price;
  const cogs = units * I.unitCost * unitCostMult;
  const salaries = salaryBill(s);
  const rd = s.project ? PROJECTS[s.project.id].costPerQuarter : 0;
  const overhead = OVERHEAD + OVERHEAD_PER_HEAD * headcount(s);
  const profit = revenue - cogs - salaries - s.marketing - rd - overhead;
  return { demand, units, capacitySales, capacityOps, share, revenue, cogs, salaries, marketing: s.marketing, rd, overhead, profit };
}

export function valuationOf(s) {
  const recent = s.history.slice(-2).map((h) => h.profit);
  const avg = recent.length ? recent.reduce((a, b) => a + b, 0) / recent.length : 0;
  return Math.round(s.cash + 20 * Math.max(0, avg) + 300 * s.quality);
}
export const scoreOf = (s) => Math.max(0, Math.round(valuationOf(s) / 1000));
export const goalOf = (s) => LEVELS[s.difficulty].goal;

// Player actions. Each returns a new state; invalid actions return the state with an explanatory log line and `rejected: true`.
const reject = (s, msg) => ({ ...clone(s), log: [msg, ...s.log].slice(0, 8), rejected: true });

export function apply(state, action) {
  if (state.over) return state;
  const s = clone(state);
  delete s.rejected;
  const say = (msg) => { s.log = [msg, ...s.log].slice(0, 8); };
  switch (action.type) {
    case "hire": {
      if (!DEPARTMENTS[action.dept]) return state;
      if (s.staff[action.dept] >= MAX_STAFF) return reject(state, `${DEPARTMENTS[action.dept].label} is at its maximum size.`);
      if (s.cash < HIRE_FEE) return reject(state, "Not enough cash for the recruiting fee.");
      s.cash -= HIRE_FEE;
      s.staff[action.dept]++;
      say(`Hired one more in ${DEPARTMENTS[action.dept].label} (fee $${HIRE_FEE}).`);
      return s;
    }
    case "fire": {
      if (!DEPARTMENTS[action.dept]) return state;
      if (s.staff[action.dept] <= (action.dept === "rd" ? 0 : 1)) return reject(state, "You need at least one person here.");
      s.cash -= SEVERANCE;
      s.staff[action.dept]--;
      say(`Let one go from ${DEPARTMENTS[action.dept].label} (severance $${SEVERANCE}).`);
      return s;
    }
    case "price": {
      const ref = INDUSTRIES[s.industry].refPrice;
      s.price = Math.round(Math.min(ref * 2, Math.max(ref * 0.5, Number(action.value) || ref)));
      return s;
    }
    case "marketing": {
      s.marketing = Math.round(Math.min(MAX_MARKETING, Math.max(0, Number(action.value) || 0)) / 500) * 500;
      return s;
    }
    case "project": {
      if (action.id === null) {
        s.project = null;
        say("Development project cancelled.");
        return s;
      }
      if (!PROJECTS[action.id]) return state;
      if (s.project) return reject(state, "Finish or cancel the current project first.");
      if (s.staff.rd < 1) return reject(state, "Hire an R&D engineer before starting development.");
      s.project = { id: action.id, progress: 0 };
      say(`Started: ${PROJECTS[action.id].label}.`);
      return s;
    }
    case "endQuarter":
      return endQuarter(s);
    default:
      return state;
  }
}

function endQuarter(s) {
  const I = INDUSTRIES[s.industry];
  const L = LEVELS[s.difficulty];
  const rnd = createRandom((s.seed + s.quarter * 7919) >>> 0);
  const notes = [];
  let unitCostMult = 1, marketMult = 1;
  if (rnd() < 0.3) {
    const kind = Math.floor(rnd() * 4);
    if (kind === 0) { unitCostMult = 1.25; notes.push("Supply shock: unit costs +25% this quarter."); }
    else if (kind === 1) { s.brand += 0.5; notes.push("A viral review boosted your brand."); }
    else if (kind === 2) { marketMult = 0.85; notes.push("Recession: market demand -15% this quarter."); }
    else if (s.staff.rd > 1) { s.staff.rd--; notes.push("A rival poached one of your engineers."); }
  }

  const f = forecast(s, { unitCostMult, marketMult });
  s.cash += f.profit;

  // Product development.
  if (s.project) {
    const def = PROJECTS[s.project.id];
    s.project.progress += s.staff.rd * RD_POINTS_PER_HEAD * I.rdGain;
    if (s.project.progress >= def.points) {
      s.quality = Math.min(100, s.quality + def.quality);
      notes.push(`${def.label} shipped: quality +${def.quality}.`);
      s.project = null;
    }
  }
  s.quality = Math.max(10, s.quality - 1); // tech debt and shifting expectations
  s.brand = Math.max(0, s.brand * 0.8 + 0.25 * (s.marketing / 10000));

  // Rivals react: they improve and chase the price of whoever sells more.
  s.rivals.forEach((r) => {
    r.quality = Math.min(95, r.quality + rnd() * L.rivalSkill * 1.4);
    const target = f.share > 0.4 ? s.price * 0.92 : I.refPrice * (0.9 + rnd() * 0.3);
    r.price = Math.round(r.price + (target - r.price) * 0.35);
    r.brand = Math.max(0.2, r.brand * 0.95 + rnd() * 0.15);
  });

  s.quarter++;
  s.history.push({
    quarter: s.quarter, units: f.units, demand: f.demand, share: f.share, revenue: f.revenue, cogs: f.cogs, salaries: f.salaries,
    marketing: f.marketing, rd: f.rd, overhead: f.overhead, profit: f.profit, cash: s.cash, valuation: valuationOf(s),
  });
  const bottleneck = f.demand > f.units ? ` Capacity limited sales (${f.units}/${f.demand} units).` : "";
  s.log = [`Q${s.quarter}: profit ${money(f.profit)}, ${f.units} units sold, share ${Math.round(f.share * 100)}%.${bottleneck}`, ...notes, ...s.log].slice(0, 8);

  if (s.cash < CREDIT_LIMIT) {
    s.over = { completed: false, summary: `Bankrupt in quarter ${s.quarter}: cash ${money(s.cash)}.` };
  } else if (s.quarter >= s.quarters) {
    const v = valuationOf(s);
    s.over = { completed: v >= goalOf(s), summary: `Valuation after ${s.quarters} quarters: ${money(v)} (goal ${money(goalOf(s))}).` };
  }
  return s;
}

export const money = (n) => `${n < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
