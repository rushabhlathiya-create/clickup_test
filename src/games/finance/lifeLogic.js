// Financial Strategy Game: a personal-finance life simulator played one quarter at a time.
import { allNum, baseValid, clamp, clone, fail, gauss, isInt, isList, isNum, isObj, isStr, note, rngFor, weightedPick } from "./common.js";

export const LIFESTYLES = { frugal: { label: "Frugal", cost: 3600, wellbeing: 45 }, normal: { label: "Comfortable", cost: 4800, wellbeing: 65 }, comfort: { label: "Lavish", cost: 6300, wellbeing: 85 } };
export const PREMIUM = { health: 300, income: 240 };
export const TAX = 0.2;
export const INVEST_MU = 0.017;
export const INVEST_SIGMA = 0.07;
export const EMERGENCY_RATE = 0.004;
export const CARD_LIMIT = 20000;
const DIFFICULTY = { easy: { fi: 90000, eventChance: 0.3 }, normal: { fi: 130000, eventChance: 0.4 }, hard: { fi: 180000, eventChance: 0.5 } };

// Decision cards: each option applies simple, visible effects (cash, debt, income %, wellbeing, expense change per quarter).
export const CARDS = {
  car: { title: "Your car broke down", text: "The old car needs a major repair, or you could replace it.", options: [
    { label: "Repair it ($1,800)", cash: -1800, wellbeing: -2 },
    { label: "Finance a newer car ($15,000 at 7%)", debt: { name: "Car loan", balance: 15000, rate: 0.07 }, wellbeing: 8 },
    { label: "Go without a car", wellbeing: -8, incomePct: -0.03 },
  ] },
  course: { title: "Professional course", text: "A certification could lift your salary.", options: [
    { label: "Enrol ($3,000, +10% salary)", cash: -3000, incomePct: 0.1, wellbeing: -2 },
    { label: "Skip it", wellbeing: 0 },
  ] },
  friend: { title: "A friend asks for a loan", text: "They need $2,000 and promise to pay it back.", options: [
    { label: "Lend $2,000", cash: -2000, wellbeing: 4, gamble: { chance: 0.5, cash: 2000 } },
    { label: "Politely decline", wellbeing: -2 },
  ] },
  sale: { title: "Big electronics sale", text: "A $1,500 home cinema on store credit (18% interest).", options: [
    { label: "Buy on credit", debt: { name: "Store credit", balance: 1500, rate: 0.18 }, wellbeing: 7 },
    { label: "Pass", wellbeing: 0 },
  ] },
  side: { title: "Side gig offer", text: "Weekend work for extra income.", options: [
    { label: "Accept (+$4,000 a year, tiring)", incomeAbs: 4000, wellbeing: -6 },
    { label: "Decline", wellbeing: 0 },
  ] },
  housing: { title: "Cheaper apartment", text: "Moving costs $800 but trims rent for good.", options: [
    { label: "Move (-$300 per quarter)", cash: -800, expenseAdj: -300, wellbeing: -2 },
    { label: "Stay put", wellbeing: 0 },
  ] },
  tip: { title: "Hot crypto tip", text: "A coworker swears this coin will double.", options: [
    { label: "Put $2,000 in", cash: -2000, gamble: { chance: 0.4, cash: 4000, elseCash: 300 }, wellbeing: 2 },
    { label: "Ignore it", wellbeing: 0 },
  ] },
};

export const debtTotal = (s) => s.debts.reduce((a, d) => a + d.balance, 0);
export const cardDebt = (s) => s.debts.filter((d) => d.rate >= 0.15).reduce((a, d) => a + d.balance, 0);
export const netWorth = (s) => Math.round(s.cash + s.emergency + s.invest - debtTotal(s));
export const quarterlyExpenses = (s) => LIFESTYLES[s.lifestyle].cost + s.expenseAdj;
export const emergencyMonths = (s) => s.emergency / Math.max(1, quarterlyExpenses(s) / 3);
export function resilience(s) {
  return Math.round((Math.min(emergencyMonths(s), 6) / 6) * 50 + (s.insurance.health ? 15 : 0) + (s.insurance.income ? 15 : 0) + (cardDebt(s) === 0 ? 20 : 0));
}
export function lifeScore(s) {
  const base = Math.max(0, netWorth(s)) / 10 + resilience(s) * 10 + s.wellbeing * 5;
  const bonus = s.over?.completed ? 1500 + (s.quarters - s.quarter) * 50 : 0;
  return Math.max(0, Math.round(base + bonus));
}

export function createGame({ settings = {}, seed = 1 } = {}) {
  const difficulty = DIFFICULTY[settings.difficulty] ? settings.difficulty : "normal";
  const years = Number(settings.years) || 10;
  const s = {
    v: 1, kind: "life", seed, difficulty, quarter: 1, quarters: years * 4, cash: 1500, emergency: 500, invest: 0,
    debts: [{ id: 1, name: "Student loan", balance: 15000, rate: 0.05 }], nextDebt: 2, salary: 38000, expenseAdj: 0, lifestyle: "normal",
    insurance: { health: false, income: false }, plan: { emergency: 30, invest: 40, debt: 20 }, jobLeft: 0, jobCovered: false, wellbeing: 65, pending: null,
    fiTarget: DIFFICULTY[difficulty].fi, history: [], eventText: "", over: null, notice: null,
  };
  return s;
}

const locked = (s) => (s.over ? "The run is over." : null);

export function setLifestyle(state, lifestyle) {
  if (locked(state)) return fail(state, locked(state));
  if (!LIFESTYLES[lifestyle]) return fail(state, "Unknown lifestyle.");
  return { ...state, lifestyle, notice: null };
}

export function toggleInsurance(state, kind) {
  if (locked(state)) return fail(state, locked(state));
  if (!(kind in PREMIUM)) return fail(state, "Unknown policy.");
  return { ...state, insurance: { ...state.insurance, [kind]: !state.insurance[kind] }, notice: null };
}

export function setPlan(state, plan) {
  if (locked(state)) return fail(state, locked(state));
  const p = { emergency: Number(plan.emergency), invest: Number(plan.invest), debt: Number(plan.debt) };
  if (Object.values(p).some((v) => !Number.isInteger(v) || v < 0 || v > 100)) return fail(state, "Percentages must be whole numbers from 0 to 100.");
  if (p.emergency + p.invest + p.debt > 100) return fail(state, "Your plan can allocate at most 100% of the surplus.");
  return { ...state, plan: p, notice: null };
}

const POCKETS = ["cash", "emergency", "invest"];

// Move money between cash, the emergency fund and investments, or pay a specific debt from cash.
export function transfer(state, from, to, amount) {
  if (locked(state)) return fail(state, locked(state));
  const a = Math.floor(Number(amount));
  if (!(a > 0)) return fail(state, "Enter an amount.");
  const debt = typeof to === "number" ? state.debts.find((d) => d.id === to) : null;
  if (!POCKETS.includes(from) || (!debt && !POCKETS.includes(to)) || from === to) return fail(state, "Invalid transfer.");
  if (a > state[from]) return fail(state, "Not enough money in the source.");
  const s = clone(state);
  s[from] -= a;
  if (debt) {
    const paid = Math.min(a, debt.balance);
    s[from] += a - paid;
    s.debts.find((d) => d.id === to).balance -= paid;
    s.debts = s.debts.filter((d) => d.balance > 0.5);
    return note(s, `Paid ${paid} toward ${debt.name}.`);
  }
  s[to] += a;
  return note(s, `Moved ${a} to ${to}.`);
}

function applyOption(s, opt, rnd) {
  if (opt.cash) s.cash += opt.cash;
  if (opt.debt) s.debts.push({ id: s.nextDebt++, ...opt.debt });
  if (opt.incomePct) s.salary = Math.round(s.salary * (1 + opt.incomePct));
  if (opt.incomeAbs) s.salary += opt.incomeAbs;
  if (opt.expenseAdj) s.expenseAdj += opt.expenseAdj;
  if (opt.wellbeing) s.wellbeing = clamp(s.wellbeing + opt.wellbeing, 0, 100);
  if (opt.gamble) s.cash += rnd() < opt.gamble.chance ? opt.gamble.cash : opt.gamble.elseCash ?? 0;
}

export function choose(state, index) {
  if (!state.pending) return fail(state, "No decision pending.");
  const card = CARDS[state.pending];
  const opt = card.options[index];
  if (!opt) return fail(state, "Pick one of the options.");
  const cashNeeded = Math.min(0, opt.cash ?? 0);
  if (state.cash + cashNeeded < 0) return fail(state, "Not enough cash for that option. Move money to cash first.");
  const s = clone(state);
  applyOption(s, opt, rngFor(s.seed, s.quarter, 33));
  s.pending = null;
  return note(s, `You chose: ${opt.label}.`);
}

function rollEvents(s) {
  const rnd = rngFor(s.seed, s.quarter, 21);
  s.eventText = "";
  if (rnd() < DIFFICULTY[s.difficulty].eventChance) {
    const id = weightedPick(rnd, [["job", s.jobLeft > 0 ? 0 : 1.2], ["medical", 1.5], ["windfall", 1], ["crash", 1], ["repair", 1], ["raise", 1]]);
    if (id === "job") {
      s.jobLeft = rnd.int(2, 3);
      s.jobCovered = s.insurance.income; // cover is fixed at the moment the job is lost
      s.eventText = `You lost your job for about ${s.jobLeft} quarters.${s.insurance.income ? " Income protection pays 60%." : " You have no income protection."}`;
    } else if (id === "medical") {
      const bill = Math.round(rnd.range(3000, 10000) / 100) * 100;
      const pay = s.insurance.health ? Math.round(bill * 0.15) : bill;
      s.cash -= pay;
      s.eventText = `Medical bill of ${bill}. You pay ${pay}${s.insurance.health ? " (insured)" : " (uninsured)"}.`;
    } else if (id === "windfall") {
      const win = Math.round(rnd.range(1500, 6000) / 100) * 100;
      s.cash += win;
      s.eventText = `Windfall: you received ${win}.`;
    } else if (id === "crash") {
      s.invest = Math.round(s.invest * 0.75);
      s.eventText = "Market crash: your investments fell 25%.";
    } else if (id === "repair") {
      const cost = Math.round(rnd.range(1200, 2500) / 100) * 100;
      s.cash -= cost;
      s.eventText = `Surprise home repair: ${cost}.`;
    } else {
      s.salary = Math.round(s.salary * 1.08);
      s.eventText = "Great news: you got an 8% raise.";
    }
  }
  if (rnd() < 0.3) {
    const ids = Object.keys(CARDS);
    s.pending = rnd.pick(ids);
  }
  coverShortfall(s); // bills and repairs must not leave the quarter with negative cash
}

function coverShortfall(s) {
  if (s.cash >= 0) return;
  for (const pocket of ["emergency", "invest"]) {
    const take = Math.min(s[pocket], -s.cash);
    s[pocket] -= take;
    s.cash += take;
  }
  if (s.cash < 0) {
    const card = s.debts.find((d) => d.name === "Credit card");
    if (card) card.balance += -s.cash;
    else s.debts.push({ id: s.nextDebt++, name: "Credit card", balance: -s.cash, rate: 0.2 });
    s.cash = 0;
  }
}

export function endQuarter(state) {
  if (locked(state)) return fail(state, locked(state));
  if (state.pending) return fail(state, "Make your decision first.");
  const s = clone(state);
  const rnd = rngFor(s.seed, s.quarter, 8);
  const gross = s.salary / 4;
  const net = gross * (1 - TAX);
  const income = s.jobLeft > 0 ? (s.jobCovered ? net * 0.6 : 0) : net;
  const premiums = (s.insurance.health ? PREMIUM.health : 0) + (s.insurance.income ? PREMIUM.income : 0);
  const expenses = quarterlyExpenses(s) + premiums;
  let debtPaid = 0;
  let interest = 0;
  for (const d of s.debts) {
    const accrued = d.balance * (d.rate / 4);
    interest += accrued;
    d.balance += accrued;
    const pay = Math.min(d.balance, Math.max(100, d.balance * 0.02));
    d.balance -= pay;
    debtPaid += pay;
  }
  s.debts = s.debts.filter((d) => d.balance > 0.5);
  const before = s.cash;
  s.cash += income - expenses - debtPaid;
  const surplus = Math.max(0, Math.min(income - expenses - debtPaid, s.cash));
  coverShortfall(s);
  if (surplus > 0) {
    // Rounded parts are capped by what is left of the surplus, so rounding can never overdraw cash.
    let left = Math.floor(surplus);
    const part = (pct) => {
      const v = Math.min(left, Math.round((surplus * pct) / 100));
      left -= v;
      return v;
    };
    const toEmergency = part(s.plan.emergency);
    const toInvest = part(s.plan.invest);
    let toDebt = part(s.plan.debt);
    s.cash -= toEmergency + toInvest;
    s.emergency += toEmergency;
    s.invest += toInvest;
    for (const d of [...s.debts].sort((a, b) => b.rate - a.rate)) {
      const pay = Math.min(toDebt, d.balance);
      d.balance -= pay;
      toDebt -= pay;
      s.cash -= pay;
    }
    s.debts = s.debts.filter((d) => d.balance > 0.5);
  }
  s.emergency = Math.round(s.emergency * (1 + EMERGENCY_RATE));
  s.invest = Math.max(0, Math.round(s.invest * (1 + INVEST_MU + INVEST_SIGMA * gauss(rnd))));
  s.cash = Math.round(s.cash);
  s.debts.forEach((d) => (d.balance = Math.round(d.balance)));
  const target = LIFESTYLES[s.lifestyle].wellbeing;
  s.wellbeing = clamp(Math.round(s.wellbeing + (target - s.wellbeing) * 0.25 - (s.jobLeft > 0 ? 4 : 0)), 0, 100);
  if (s.jobLeft > 0) s.jobLeft -= 1;
  if (s.jobLeft === 0) s.jobCovered = false;
  s.history.push({ quarter: s.quarter, income: Math.round(income), expenses: Math.round(expenses), interest: Math.round(interest), netWorth: netWorth(s), cashChange: s.cash - before });
  if (cardDebt(s) > CARD_LIMIT) {
    s.over = { completed: false, summary: `Debt spiral in quarter ${s.quarter}: high-interest debt passed ${CARD_LIMIT}.` };
  } else if (s.invest >= s.fiTarget && cardDebt(s) === 0) {
    s.over = { completed: true, summary: `Financially independent in quarter ${s.quarter}: investments ${s.invest} reached the ${s.fiTarget} goal. Net worth ${netWorth(s)}.` };
  } else if (s.quarter >= s.quarters) {
    s.over = { completed: false, summary: `Time is up: net worth ${netWorth(s)}, investments ${s.invest} of ${s.fiTarget} needed.` };
  }
  if (s.over) return { ...s, notice: null };
  s.quarter += 1;
  rollEvents(s);
  return { ...s, notice: s.eventText ? { type: "warn", text: s.eventText } : null };
}

const YEARS = [7, 10, 15];

// Saved snapshots may be any JSON from the server: accept only a well-formed, still-running life run.
export function validate(s) {
  if (!baseValid(s, "life") || !(s.difficulty in DIFFICULTY)) return false;
  if (!YEARS.some((y) => y * 4 === s.quarters) || !isInt(s.quarter, 1, s.quarters)) return false;
  if (!isNum(s.cash) || !isNum(s.emergency) || !isNum(s.invest) || s.cash < 0 || s.emergency < 0 || s.invest < 0) return false;
  if (!isNum(s.salary) || s.salary <= 0 || !isNum(s.expenseAdj) || !isNum(s.fiTarget) || s.fiTarget <= 0 || !isNum(s.wellbeing) || s.wellbeing < 0 || s.wellbeing > 100) return false;
  if (!isInt(s.nextDebt) || !isList(s.debts, 100) || !s.debts.every((d) => isObj(d) && isInt(d.id) && isStr(d.name) && isNum(d.balance) && d.balance >= 0 && isNum(d.rate) && d.rate >= 0 && d.rate <= 1)) return false;
  if (!Object.hasOwn(LIFESTYLES, s.lifestyle) || !isObj(s.insurance) || typeof s.insurance.health !== "boolean" || typeof s.insurance.income !== "boolean") return false;
  if (!isObj(s.plan) || !["emergency", "invest", "debt"].every((k) => isInt(s.plan[k], 0, 100)) || s.plan.emergency + s.plan.invest + s.plan.debt > 100) return false;
  if (!isInt(s.jobLeft, 0, 3) || (s.jobCovered !== undefined && typeof s.jobCovered !== "boolean")) return false;
  if (s.pending !== null && !Object.hasOwn(CARDS, s.pending)) return false;
  if (!isStr(s.eventText ?? "")) return false;
  return isList(s.history, 100) && s.history.every((h) => allNum(h, ["quarter", "income", "expenses", "interest", "netWorth", "cashChange"]));
}
