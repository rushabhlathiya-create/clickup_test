// Business Finance Simulator: run a small shop month by month (price, stock, staff, marketing, loans).
import { allNum, baseValid, clamp, clone, fail, gauss, isInt, isList, isNum, isObj, isStr, note, rngFor, weightedPick } from "./common.js";

export const UNIT_COST = 9;
export const REF_PRICE = 20;
export const RENT = 1200;
export const SALARY = 800;
export const HIRE_FEE = 400;
export const MAX_STAFF = 4;
export const OWNER_CAPACITY = 120;
export const STAFF_CAPACITY = 130;
export const WAREHOUSE = 800;
export const HOLDING = 0.4;
export const LOAN_RATE = 0.015;
export const CREDIT_LIMIT = 15000;
export const MAX_MARKETING = 2000;
const BASE_DEMAND = 320;
const DIFFICULTY = { easy: { demand: 1.1, eventChance: 0.25, goal: 10000 }, normal: { demand: 1, eventChance: 0.35, goal: 15000 }, hard: { demand: 0.9, eventChance: 0.45, goal: 20000 } };

const EVENTS = {
  shortage: { text: "Supplier shortage: stock costs 35% more.", costMult: 1.35, months: 2 },
  recession: { text: "Local downturn: customers spend 25% less.", demandMult: 0.75, months: 3 },
  buzz: { text: "Viral buzz: demand jumps 35%.", demandMult: 1.35, months: 2 },
  competitor: { text: "A competitor opened nearby: demand down 15%.", demandMult: 0.85, months: 3 },
  breakdown: { text: "Equipment breakdown: repairs cost $800.", cash: -800, months: 0 },
  refund: { text: "Tax refund: +$600.", cash: 600, months: 0 },
};

export const netWorth = (s) => Math.round(s.cash + s.inventory * s.invCost - s.debt);
export const businessScore = (s) => Math.max(0, netWorth(s) - s.startCash);
export const unitCost = (s) => Math.round(UNIT_COST * (s.event?.costMult ?? 1) * 100) / 100;
export const capacity = (s) => OWNER_CAPACITY + STAFF_CAPACITY * s.staff;
export const fixedCosts = (s) => RENT + SALARY * s.staff + Math.round(s.debt * LOAN_RATE);

export function expectedDemand(s, noise = 0) {
  const seasonal = 1 + 0.15 * Math.sin((2 * Math.PI * s.month) / 12);
  const priceEffect = (s.price / REF_PRICE) ** -1.8;
  const marketing = 1 + 0.5 * Math.sqrt(s.marketing / 1000);
  return Math.max(0, BASE_DEMAND * DIFFICULTY[s.difficulty].demand * seasonal * (s.event?.demandMult ?? 1) * priceEffect * marketing * s.reputation * (1 + noise));
}

function rollEvent(s) {
  const rnd = rngFor(s.seed, s.month, 91);
  if (s.event && s.event.monthsLeft > 0) return;
  s.event = null;
  if (rnd() >= DIFFICULTY[s.difficulty].eventChance) return;
  const id = weightedPick(rnd, [["shortage", 2], ["recession", 1.5], ["buzz", 2], ["competitor", 1.5], ["breakdown", 1.5], ["refund", 1]]);
  const e = EVENTS[id];
  if (e.cash) s.cash += e.cash;
  s.event = { id, text: e.text, costMult: e.costMult ?? 1, demandMult: e.demandMult ?? 1, monthsLeft: e.months };
  s.eventLog = e.text;
}

export function createGame({ settings = {}, seed = 1 } = {}) {
  const difficulty = DIFFICULTY[settings.difficulty] ? settings.difficulty : "normal";
  const startCash = Number(settings.startingCash) || 10000;
  const months = Number(settings.months) || 12;
  const s = {
    v: 1, kind: "business", seed, difficulty, month: 1, months, startCash, cash: startCash, inventory: 60, invCost: UNIT_COST,
    staff: 0, price: REF_PRICE, marketing: 0, debt: 0, reputation: 1, event: null, eventLog: "", goalGain: DIFFICULTY[difficulty].goal,
    purchases: 0, loanFlow: 0, history: [], over: null, notice: null,
  };
  rollEvent(s);
  return s;
}

const locked = (s) => (s.over ? "The run is over." : null);

export function setPrice(state, price) {
  if (locked(state)) return fail(state, locked(state));
  const p = Math.round(Number(price));
  if (!(p >= 8 && p <= 45)) return fail(state, "Price must be between $8 and $45.");
  return { ...state, price: p, notice: null };
}

export function orderStock(state, units) {
  if (locked(state)) return fail(state, locked(state));
  const n = Math.floor(Number(units));
  if (!(n > 0)) return fail(state, "Order at least one unit.");
  if (state.inventory + n > WAREHOUSE) return fail(state, `The warehouse holds ${WAREHOUSE} units.`);
  const cost = Math.round(n * unitCost(state) * 100) / 100;
  if (cost > state.cash) return fail(state, "Not enough cash for that order.");
  const s = clone(state);
  s.invCost = (s.inventory * s.invCost + cost) / (s.inventory + n);
  s.inventory += n;
  s.cash = Math.round((s.cash - cost) * 100) / 100;
  s.purchases += cost;
  return note(s, `Ordered ${n} units for $${Math.round(cost)}.`);
}

export function hire(state) {
  if (locked(state)) return fail(state, locked(state));
  if (state.staff >= MAX_STAFF) return fail(state, `Maximum ${MAX_STAFF} employees.`);
  if (state.cash < HIRE_FEE) return fail(state, `Hiring costs a $${HIRE_FEE} fee.`);
  return note({ ...state, staff: state.staff + 1, cash: state.cash - HIRE_FEE }, "Hired an employee (+130 units capacity).");
}

export function fire(state) {
  if (locked(state)) return fail(state, locked(state));
  if (state.staff <= 0) return fail(state, "No employees to let go.");
  return note({ ...state, staff: state.staff - 1 }, "Employee let go.");
}

export function setMarketing(state, amount) {
  if (locked(state)) return fail(state, locked(state));
  const a = Math.round(Number(amount));
  if (!(a >= 0 && a <= MAX_MARKETING)) return fail(state, `Marketing budget is $0 to $${MAX_MARKETING}.`);
  if (a > state.cash) return fail(state, "Not enough cash for that budget.");
  return { ...state, marketing: a, notice: null };
}

export function borrow(state, amount) {
  if (locked(state)) return fail(state, locked(state));
  const a = Math.floor(Number(amount));
  if (!(a > 0)) return fail(state, "Enter an amount to borrow.");
  if (state.debt + a > CREDIT_LIMIT) return fail(state, `Credit limit is $${CREDIT_LIMIT}.`);
  return note({ ...state, debt: state.debt + a, cash: state.cash + a, loanFlow: state.loanFlow + a }, `Borrowed $${a} at 1.5% a month.`);
}

export function repay(state, amount) {
  if (locked(state)) return fail(state, locked(state));
  const a = Math.min(Math.floor(Number(amount)), state.debt);
  if (!(a > 0)) return fail(state, "Nothing to repay.");
  if (a > state.cash) return fail(state, "Not enough cash to repay that much.");
  return note({ ...state, debt: state.debt - a, cash: state.cash - a, loanFlow: state.loanFlow - a }, `Repaid $${a}.`);
}

export function endMonth(state) {
  if (locked(state)) return fail(state, locked(state));
  const s = clone(state);
  const rnd = rngFor(s.seed, s.month, 5);
  const demand = expectedDemand(s, 0.1 * gauss(rnd));
  const sold = Math.floor(Math.min(demand, s.inventory, capacity(s)));
  const revenue = sold * s.price;
  const cogs = Math.round(sold * s.invCost * 100) / 100;
  s.inventory -= sold;
  const holding = Math.round(s.inventory * HOLDING);
  const interest = Math.round(s.debt * LOAN_RATE);
  const salaries = SALARY * s.staff;
  const opex = RENT + salaries + s.marketing + holding;
  const netIncome = Math.round(revenue - cogs - opex - interest);
  s.cash = Math.round((s.cash + revenue - opex - interest) * 100) / 100;
  s.reputation = clamp(s.reputation + (sold >= demand * 0.95 ? 0.02 : -0.04) + (s.price <= REF_PRICE - 3 ? 0.01 : 0), 0.7, 1.3);
  s.history.push({ month: s.month, sold, demand: Math.round(demand), revenue, cogs: Math.round(cogs), opex, interest, netIncome, purchases: Math.round(s.purchases), loanFlow: s.loanFlow, cash: Math.round(s.cash), netWorth: netWorth(s) });
  s.purchases = 0;
  s.loanFlow = 0;
  s.marketing = 0;
  if (s.event) s.event.monthsLeft -= 1;
  s.eventLog = "";
  const worth = netWorth(s);
  if (s.cash < 0) {
    s.over = { completed: false, summary: `Bankrupt in month ${s.month}: cash ran out (net worth ${worth}).` };
    return { ...s, notice: null };
  }
  if (s.month >= s.months) {
    const gain = worth - s.startCash;
    s.over = { completed: gain >= s.goalGain, summary: `Final net worth $${worth.toLocaleString("en-US")} (${gain >= 0 ? "+" : ""}${gain}); target gain was ${s.goalGain}.` };
    return { ...s, notice: null };
  }
  s.month += 1;
  rollEvent(s);
  return { ...s, notice: s.eventLog ? { type: "warn", text: s.eventLog } : null };
}

const MONTHS = [12, 18];
const START_CASH = [5000, 10000, 20000];

// Saved snapshots may be any JSON from the server: accept only a well-formed, still-running business run.
export function validate(s) {
  if (!baseValid(s, "business") || !(s.difficulty in DIFFICULTY)) return false;
  if (!MONTHS.includes(s.months) || !isInt(s.month, 1, s.months) || !START_CASH.includes(s.startCash)) return false;
  if (!allNum(s, ["cash", "inventory", "invCost", "reputation", "goalGain", "purchases", "loanFlow"]) || s.inventory < 0 || s.invCost <= 0 || s.reputation < 0) return false;
  if (!isInt(s.staff, 0, MAX_STAFF) || !isInt(s.price, 8, 45) || !isNum(s.marketing) || s.marketing < 0 || s.marketing > MAX_MARKETING) return false;
  if (!isNum(s.debt) || s.debt < 0 || s.debt > CREDIT_LIMIT) return false;
  if (s.event !== null && !(isObj(s.event) && Object.hasOwn(EVENTS, s.event.id) && isStr(s.event.text) && isNum(s.event.costMult) && isNum(s.event.demandMult) && isInt(s.event.monthsLeft, -1, 100))) return false;
  if (!isStr(s.eventLog ?? "")) return false;
  const keys = ["month", "sold", "demand", "revenue", "cogs", "opex", "interest", "netIncome", "purchases", "loanFlow", "cash", "netWorth"];
  return isList(s.history, 100) && s.history.every((h) => allNum(h, keys));
}
