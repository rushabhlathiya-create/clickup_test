// Banking Management Game: approve loans, set rates, manage deposits and liquidity. Amounts are in $ thousands.
import { allNum, baseValid, clamp, clone, fail, gauss, isInt, isList, isNum, isObj, isStr, note, rngFor, weightedPick } from "./common.js";

export const RESERVE_RATIO = 0.1;
export const MIN_CAPITAL = 0.08;
export const SEIZE_CAPITAL = 0.04;
export const CENTRAL_LIMIT = 3000;
export const OPEX = 40;
const NAMES = ["Alder Bakery", "Brightwell Motors", "Cobalt Clinic", "Delta Farms", "Evergreen Homes", "Fox & Finch Cafe", "Granite Builders", "Harbor Logistics", "Iris Studio", "Juniper Labs", "Kestrel Fitness", "Lumen Print", "Meridian Hotel", "Nova Retail", "Orchard Foods", "Pioneer Tools"];
const PURPOSES = ["Equipment", "Working capital", "Expansion", "Mortgage", "Refinancing", "Vehicle fleet"];
const DIFFICULTY = { easy: { eventChance: 0.25, mult: 0.85 }, normal: { eventChance: 0.35, mult: 1 }, hard: { eventChance: 0.45, mult: 1.25 } };

export const grade = (score) => (score >= 740 ? "A" : score >= 680 ? "B" : score >= 620 ? "C" : score >= 560 ? "D" : "E");
export const recoveryRate = (collateral) => (collateral ? 0.65 : 0.25);
export const loanBook = (s) => s.loans.reduce((a, l) => a + l.principal, 0);
export const equityOf = (s) => Math.round(s.reserves + loanBook(s) - s.deposits - s.borrowed);
export const capitalRatio = (s) => {
  const book = loanBook(s);
  return book > 0 ? equityOf(s) / book : equityOf(s) > 0 ? 1 : 0;
};
export const lendingRate = (s) => s.baseRate + s.spread;
export const reserveNeed = (s) => Math.ceil(s.deposits * RESERVE_RATIO);
export function bankScore(s) {
  const gain = Math.max(0, equityOf(s) - s.startEquity);
  return Math.round(gain * 3 * (0.5 + 5 * clamp(capitalRatio(s), 0, 0.2)));
}

function baseRisk(app) {
  return clamp(0.002 + (Math.max(0, 760 - app.creditScore) / 400) * 0.05 + Math.max(0, app.dti - 0.3) * 0.06, 0.001, 0.15);
}

function makeQueue(s) {
  const rnd = rngFor(s.seed, s.quarter, 3);
  const count = rnd.int(3, 5);
  return Array.from({ length: count }, () => {
    const creditScore = Math.round(clamp(640 + gauss(rnd) * 90, 440, 830));
    const dti = Math.round(clamp(0.3 + gauss(rnd) * 0.12, 0.08, 0.65) * 100) / 100;
    s.nextId += 1;
    return {
      id: s.nextId, name: rnd.pick(NAMES), purpose: rnd.pick(PURPOSES), amount: Math.round(rnd.range(120, 700) / 10) * 10,
      creditScore, dti, income: Math.round(rnd.range(60, 220)), collateral: rnd() < 0.5, term: rnd.int(4, 10), hidden: Math.round(clamp(1 + gauss(rnd) * 0.3, 0.55, 1.7) * 100) / 100,
    };
  });
}

function rollEvent(s) {
  const rnd = rngFor(s.seed, s.quarter, 77);
  if (s.macro && s.macro.left > 0) return;
  s.macro = null;
  s.eventText = "";
  if (rnd() >= DIFFICULTY[s.difficulty].eventChance) return;
  const id = weightedPick(rnd, [["run", 2], ["rates_up", 1.5], ["rates_down", 1.5], ["recession", 2], ["boom", 1.5]]);
  if (id === "run") s.macro = { id, text: "Depositors are nervous: heavy withdrawals expected this quarter. Build liquidity or raise deposit rates.", left: 1, defaultMult: 1 };
  if (id === "rates_up") { s.baseRate = round3(Math.min(0.09, s.baseRate + 0.01)); s.macro = { id, text: "Central bank raised the base rate by 1%.", left: 1, defaultMult: 1.1 }; }
  if (id === "rates_down") { s.baseRate = round3(Math.max(0.02, s.baseRate - 0.01)); s.macro = { id, text: "Central bank cut the base rate by 1%.", left: 1, defaultMult: 0.95 }; }
  if (id === "recession") s.macro = { id, text: "Recession: borrowers are struggling and defaults will rise for 3 quarters.", left: 3, defaultMult: 2 };
  if (id === "boom") s.macro = { id, text: "Economic boom: defaults are lower for 2 quarters.", left: 2, defaultMult: 0.6 };
  s.eventText = s.macro.text;
}
const round3 = (v) => Math.round(v * 1000) / 1000;

export function createGame({ settings = {}, seed = 1 } = {}) {
  const difficulty = DIFFICULTY[settings.difficulty] ? settings.difficulty : "normal";
  const quarters = Number(settings.quarters) || 16;
  const loans = [1, 2, 3, 4].map((i) => ({ id: i, name: NAMES[i], principal: 2000, rate: 0.08, remaining: 4 + i * 2, pd: 0.006, collateral: i % 2 === 0 }));
  const s = {
    v: 1, kind: "bank", seed, difficulty, quarter: 1, quarters, reserves: 3000, loans, deposits: 9500, borrowed: 0, baseRate: 0.04, spread: 0.04, depositRate: 0.025,
    nextId: 10, queue: [], macro: null, eventText: "", history: [], startEquity: 1500, over: null, notice: null,
  };
  s.startEquity = equityOf(s);
  rollEvent(s);
  s.queue = makeQueue(s);
  return s;
}

const done = (s) => (s.over ? fail(s, "The run is over.") : null);

export function setSpread(state, spread) {
  if (state.over) return done(state);
  const v = round3(Number(spread));
  if (!(v >= 0.01 && v <= 0.1)) return fail(state, "Lending margin must be 1% to 10%.");
  return { ...state, spread: v, notice: null };
}

export function setDepositRate(state, rate) {
  if (state.over) return done(state);
  const v = round3(Number(rate));
  if (!(v >= 0 && v <= state.baseRate + 0.03)) return fail(state, "Deposit rate must be between 0% and base rate + 3%.");
  return { ...state, depositRate: v, notice: null };
}

export function approveLoan(state, id) {
  if (state.over) return done(state);
  const app = state.queue.find((a) => a.id === id);
  if (!app) return fail(state, "That application is gone.");
  if (state.reserves - app.amount < reserveNeed(state)) return fail(state, "Reserves would fall below the 10% requirement. Raise liquidity first.");
  const book = loanBook(state) + app.amount;
  if (equityOf(state) / book < MIN_CAPITAL) return fail(state, "Capital ratio would fall below the 8% regulatory minimum.");
  const s = clone(state);
  const adverse = Math.max(0, s.spread - 0.04) * 0.25;
  s.reserves -= app.amount;
  s.loans.push({ id: app.id, name: app.name, principal: app.amount, rate: round3(lendingRate(s)), remaining: app.term, pd: baseRisk(app) * app.hidden + adverse, collateral: app.collateral });
  s.queue = s.queue.filter((a) => a.id !== id);
  return note(s, `Approved ${app.name}: ${app.amount}k at ${(lendingRate(s) * 100).toFixed(1)}%.`);
}

export function denyLoan(state, id) {
  if (state.over) return done(state);
  if (!state.queue.some((a) => a.id === id)) return fail(state, "That application is gone.");
  return { ...state, queue: state.queue.filter((a) => a.id !== id), notice: null };
}

export function borrowCentral(state, amount) {
  if (state.over) return done(state);
  const a = Math.floor(Number(amount));
  if (!(a > 0)) return fail(state, "Enter an amount.");
  if (state.borrowed + a > CENTRAL_LIMIT) return fail(state, `Central bank facility is limited to ${CENTRAL_LIMIT}k.`);
  return note({ ...state, borrowed: state.borrowed + a, reserves: state.reserves + a }, `Borrowed ${a}k at base + 2%.`);
}

export function repayCentral(state, amount) {
  if (state.over) return done(state);
  const a = Math.min(Math.floor(Number(amount)), state.borrowed);
  if (!(a > 0)) return fail(state, "Nothing to repay.");
  if (state.reserves - a < reserveNeed(state)) return fail(state, "Repaying would breach the reserve requirement.");
  return note({ ...state, borrowed: state.borrowed - a, reserves: state.reserves - a }, `Repaid ${a}k.`);
}

function sellLoansToCover(s, shortfall) {
  const sorted = [...s.loans].sort((a, b) => b.principal - a.principal);
  let raised = 0;
  let haircut = 0;
  for (const l of sorted) {
    if (raised >= shortfall) break;
    const price = l.principal * 0.85;
    raised += price;
    haircut += l.principal * 0.15;
    s.loans = s.loans.filter((x) => x.id !== l.id);
  }
  s.reserves += raised;
  return { raised, haircut };
}

export function endQuarter(state) {
  if (state.over) return done(state);
  const s = clone(state);
  const rnd = rngFor(s.seed, s.quarter, 9);
  let interestIn = 0;
  let losses = 0;
  const defaultMult = s.macro?.defaultMult ?? 1;
  const survivors = [];
  for (const l of s.loans) {
    if (rnd() < clamp(l.pd * defaultMult, 0, 0.9)) {
      const recovered = l.principal * recoveryRate(l.collateral);
      s.reserves += recovered;
      losses += l.principal - recovered;
      continue;
    }
    interestIn += (l.principal * l.rate) / 4;
    const repaid = l.principal / l.remaining;
    s.reserves += repaid;
    l.principal -= repaid;
    l.remaining -= 1;
    if (l.remaining > 0) survivors.push(l);
  }
  s.loans = survivors;
  s.reserves += interestIn;
  const depositCost = (s.deposits * s.depositRate) / 4;
  const borrowCost = (s.borrowed * (s.baseRate + 0.02)) / 4;
  const opex = OPEX + loanBook(s) * 0.001;
  s.reserves -= depositCost + borrowCost + opex;
  let withdrawn = 0;
  let forcedHaircut = 0;
  if (s.macro?.id === "run") {
    withdrawn = s.deposits * clamp(0.28 - Math.max(0, s.depositRate - 0.03) * 4, 0.08, 0.28);
  } else {
    const flow = s.deposits * (0.01 + (s.depositRate - (s.baseRate - 0.015)) * 2.5 + 0.01 * gauss(rnd));
    withdrawn = -flow;
  }
  s.deposits -= withdrawn;
  s.reserves -= withdrawn;
  if (s.reserves < 0) {
    const { haircut } = sellLoansToCover(s, -s.reserves);
    forcedHaircut = haircut;
    losses += haircut;
  }
  s.reserves = Math.round(s.reserves * 100) / 100;
  s.deposits = Math.round(s.deposits * 100) / 100;
  const equity = equityOf(s);
  const prev = s.history.length ? s.history[s.history.length - 1].equity : s.startEquity;
  s.history.push({ quarter: s.quarter, interest: Math.round(interestIn), costs: Math.round(depositCost + borrowCost + opex), losses: Math.round(losses), profit: equity - prev, equity, ratio: round3(capitalRatio(s)), forced: Math.round(forcedHaircut) > 0 });
  if (s.macro) s.macro.left -= 1;
  const ratio = capitalRatio(s);
  if (s.reserves < 0 || equity <= 0) {
    s.over = { completed: false, summary: `Insolvent in quarter ${s.quarter}: liabilities exceeded assets.` };
  } else if (ratio < SEIZE_CAPITAL) {
    s.over = { completed: false, summary: `Regulators closed the bank in quarter ${s.quarter}: capital ratio ${(ratio * 100).toFixed(1)}%.` };
  } else if (s.quarter >= s.quarters) {
    const completed = equity >= s.startEquity * 1.3 && ratio >= MIN_CAPITAL;
    s.over = { completed, summary: `Equity ${equity}k (started ${s.startEquity}k), capital ratio ${(ratio * 100).toFixed(1)}%.` };
  }
  if (s.over) return { ...s, queue: [], notice: null };
  s.quarter += 1;
  rollEvent(s);
  s.queue = makeQueue(s);
  return { ...s, notice: s.eventText ? { type: "warn", text: s.eventText } : null };
}

const QUARTERS = [12, 16, 24];
const MACROS = ["run", "rates_up", "rates_down", "recession", "boom"];

// Saved snapshots may be any JSON from the server: accept only a well-formed, still-running bank run.
export function validate(s) {
  if (!baseValid(s, "bank") || !(s.difficulty in DIFFICULTY)) return false;
  if (!QUARTERS.includes(s.quarters) || !isInt(s.quarter, 1, s.quarters) || !isInt(s.nextId)) return false;
  if (!allNum(s, ["reserves", "deposits", "borrowed", "baseRate", "spread", "depositRate", "startEquity"])) return false;
  if (s.deposits < 0 || s.borrowed < 0 || s.borrowed > CENTRAL_LIMIT || s.baseRate < 0 || s.baseRate > 0.2 || s.spread < 0 || s.spread > 0.2 || s.depositRate < 0 || s.depositRate > 0.3) return false;
  if (!isList(s.loans, 200) || !s.loans.every((l) => allNum(l, ["principal", "rate", "pd"]) && l.principal >= 0 && isInt(l.id) && isStr(l.name) && isInt(l.remaining, 0, 1000) && typeof l.collateral === "boolean")) return false;
  const app = (a) => allNum(a, ["amount", "creditScore", "dti", "income", "hidden"]) && isInt(a.id) && isStr(a.name) && isStr(a.purpose) && isInt(a.term, 1, 1000) && typeof a.collateral === "boolean";
  if (!isList(s.queue, 50) || !s.queue.every(app)) return false;
  if (s.macro !== null && !(isObj(s.macro) && MACROS.includes(s.macro.id) && isStr(s.macro.text) && isInt(s.macro.left, 0, 10) && isNum(s.macro.defaultMult))) return false;
  if (!isStr(s.eventText ?? "")) return false;
  return isList(s.history, 100) && s.history.every((h) => allNum(h, ["quarter", "interest", "costs", "losses", "profit", "equity", "ratio"]) && typeof h.forced === "boolean");
}
