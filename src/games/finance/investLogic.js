// Investment Management Game: allocate across five asset classes and rebalance yearly through economic regimes.
import { allNum, baseValid, clamp, clone, fail, gauss, isInt, isList, isNum, isObj, note, rngFor, weightedPick } from "./common.js";

export const ASSETS = [
  { key: "stocks", label: "Stocks", rho: 0.9 },
  { key: "bonds", label: "Bonds", rho: -0.2 },
  { key: "realEstate", label: "Real estate", rho: 0.5 },
  { key: "savings", label: "Savings", rho: 0 },
  { key: "crypto", label: "Crypto", rho: 0.45 },
];
export const REGIMES = {
  boom: { label: "Boom", cpi: 0.03, assets: { stocks: [0.16, 0.14], bonds: [0.03, 0.05], realEstate: [0.11, 0.08], savings: [0.03, 0.002], crypto: [0.4, 0.6] } },
  normal: { label: "Steady growth", cpi: 0.02, assets: { stocks: [0.09, 0.15], bonds: [0.04, 0.05], realEstate: [0.06, 0.08], savings: [0.025, 0.002], crypto: [0.1, 0.6] } },
  recession: { label: "Recession", cpi: 0.01, assets: { stocks: [-0.18, 0.22], bonds: [0.08, 0.06], realEstate: [-0.06, 0.12], savings: [0.01, 0.002], crypto: [-0.45, 0.7] } },
  inflation: { label: "High inflation", cpi: 0.07, assets: { stocks: [0.02, 0.18], bonds: [-0.05, 0.08], realEstate: [0.08, 0.09], savings: [0.03, 0.002], crypto: [-0.05, 0.6] } },
};
const TRANSITIONS = {
  normal: [["normal", 0.6], ["boom", 0.2], ["recession", 0.1], ["inflation", 0.1]],
  boom: [["boom", 0.4], ["normal", 0.45], ["recession", 0.15]],
  recession: [["recession", 0.25], ["normal", 0.5], ["boom", 0.25]],
  inflation: [["inflation", 0.3], ["normal", 0.4], ["recession", 0.3]],
};
export const TRADE_COST = 0.004;
const DIFFICULTY = { easy: { vol: 0.8, accuracy: 0.75 }, normal: { vol: 1, accuracy: 0.65 }, hard: { vol: 1.25, accuracy: 0.5 } };
const BENCHMARK = { stocks: 60, bonds: 40, realEstate: 0, savings: 0, crypto: 0 };
export const DEFAULT_WEIGHTS = { stocks: 50, bonds: 30, realEstate: 10, savings: 10, crypto: 0 };

export const weightSum = (w) => ASSETS.reduce((a, x) => a + (w[x.key] ?? 0), 0);

function pickRegime(prev, seed, year) {
  return weightedPick(rngFor(seed, year, 1), TRANSITIONS[prev]);
}
function makeForecast(s, trueRegime) {
  const rnd = rngFor(s.seed, s.year, 2);
  if (rnd() < DIFFICULTY[s.difficulty].accuracy) return trueRegime;
  return rnd.pick(Object.keys(REGIMES).filter((r) => r !== trueRegime));
}

export function yearReturns(seed, year, regime, vol) {
  const m = gauss(rngFor(seed, year, 3));
  const out = {};
  ASSETS.forEach((a, i) => {
    const [mu, sd] = REGIMES[regime].assets[a.key];
    const e = gauss(rngFor(seed, year, 10 + i));
    out[a.key] = clamp(mu + sd * vol * (a.rho * m + Math.sqrt(1 - a.rho * a.rho) * e), -0.9, 2);
  });
  return out;
}

export function sharpe(s) {
  const n = s.history.length;
  if (n < 2) return 0;
  const ex = s.history.map((h) => h.ret - h.rf);
  const mean = ex.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(ex.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  return sd > 1e-9 ? mean / sd : 0;
}

export function investScore(s) {
  if (s.year === 0) return 0;
  const gain = Math.max(0, (s.wealth - s.contributed) / 50);
  const beat = Math.max(0, s.wealth / s.bench - 1) * 5000;
  return Math.min(100000, Math.round(gain + Math.min(beat, 20000) + Math.max(0, sharpe(s)) * 1500));
}

export function createGame({ settings = {}, seed = 1 } = {}) {
  const difficulty = DIFFICULTY[settings.difficulty] ? settings.difficulty : "normal";
  const startWealth = Number(settings.startingWealth) || 100000;
  const s = {
    v: 1, kind: "invest", seed, difficulty, year: 0, years: Number(settings.years) || 20, startWealth, contribution: Math.round(startWealth * 0.05),
    wealth: startWealth, bench: startWealth, contributed: startWealth, weights: { ...DEFAULT_WEIGHTS }, current: null, regime: "normal", forecast: "normal", history: [], over: null, notice: null,
  };
  s.regime = pickRegime("normal", seed, 1);
  s.forecast = makeForecast({ ...s, year: 1 }, s.regime);
  return s;
}

export function setAllocation(state, weights) {
  if (state.over) return fail(state, "The run is over.");
  const w = {};
  for (const a of ASSETS) {
    const v = Number(weights[a.key] ?? 0);
    if (!Number.isInteger(v) || v < 0 || v > 100) return fail(state, `${a.label} must be a whole percentage from 0 to 100.`);
    w[a.key] = v;
  }
  if (weightSum(w) !== 100) return fail(state, `Allocation must total 100% (now ${weightSum(w)}%).`);
  return { ...state, weights: w, notice: null };
}

export const turnover = (s) => (s.current ? ASSETS.reduce((a, x) => a + Math.abs(s.weights[x.key] - s.current[x.key]), 0) / 200 : 0);

export function advanceYear(state) {
  if (state.over) return fail(state, "The run is over.");
  if (weightSum(state.weights) !== 100) return fail(state, "Allocation must total 100%.");
  const s = clone(state);
  const year = s.year + 1;
  const vol = DIFFICULTY[s.difficulty].vol;
  const returns = yearReturns(s.seed, year, s.regime, vol);
  const start = s.wealth + (year > 1 ? s.contribution : 0);
  if (year > 1) {
    s.contributed += s.contribution;
    s.bench += s.contribution;
  }
  const cost = start * turnover(s) * TRADE_COST;
  const invested = start - cost;
  const values = Object.fromEntries(ASSETS.map((a) => [a.key, (invested * s.weights[a.key]) / 100 * (1 + returns[a.key])]));
  const end = Object.values(values).reduce((a, b) => a + b, 0);
  s.current = Object.fromEntries(ASSETS.map((a) => [a.key, Math.round((values[a.key] / end) * 100)]));
  const benchRet = ASSETS.reduce((a, x) => a + (BENCHMARK[x.key] / 100) * returns[x.key], 0);
  const benchStart = s.bench;
  s.bench = benchStart * (1 + benchRet);
  s.history.push({ year, regime: s.regime, ret: end / start - 1, benchRet, rf: returns.savings, cost: Math.round(cost), wealth: Math.round(end), bench: Math.round(s.bench), weights: { ...s.weights }, returns });
  s.wealth = end;
  s.year = year;
  if (year >= s.years) {
    const beat = s.wealth >= s.bench;
    s.over = { completed: beat, summary: `Final wealth $${Math.round(s.wealth).toLocaleString("en-US")} vs benchmark $${Math.round(s.bench).toLocaleString("en-US")}; Sharpe ${sharpe(s).toFixed(2)}.` };
    return { ...s, notice: null };
  }
  s.regime = pickRegime(s.regime, s.seed, year + 1);
  s.forecast = makeForecast({ ...s, year: year + 1 }, s.regime);
  return note(s, `Year ${year}: ${REGIMES[s.history[year - 1].regime].label}, portfolio ${(s.history[year - 1].ret * 100).toFixed(1)}%.`);
}

const YEARS = [10, 20, 30];
const WEALTH = [50000, 100000, 250000];
const weightsOk = (w) => isObj(w) && ASSETS.every((a) => isInt(w[a.key], 0, 100)) && weightSum(w) === 100;

// Saved snapshots may be any JSON from the server: accept only a well-formed, still-running invest run.
export function validate(s) {
  if (!baseValid(s, "invest") || !(s.difficulty in DIFFICULTY)) return false;
  if (!YEARS.includes(s.years) || !isInt(s.year, 0, s.years - 1) || !WEALTH.includes(s.startWealth)) return false;
  if (!isNum(s.contribution) || !isNum(s.wealth) || s.wealth <= 0 || !isNum(s.bench) || s.bench <= 0 || !isNum(s.contributed) || s.contributed <= 0) return false;
  if (!weightsOk(s.weights) || !Object.hasOwn(REGIMES, s.regime) || !Object.hasOwn(REGIMES, s.forecast)) return false;
  if (s.current !== null && !(isObj(s.current) && ASSETS.every((a) => isNum(s.current[a.key])))) return false;
  if ((s.year === 0) !== (s.current === null)) return false;
  if (!isList(s.history, 100) || s.history.length !== s.year) return false;
  return s.history.every((h) => allNum(h, ["year", "ret", "benchRet", "rf", "cost", "wealth", "bench"]) && Object.hasOwn(REGIMES, h.regime) && weightsOk(h.weights) && isObj(h.returns));
}
