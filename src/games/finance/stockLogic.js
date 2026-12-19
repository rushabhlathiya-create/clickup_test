// Stock Market Simulator: geometric random walk prices, sector news, long/short trading.
import { baseValid, clone, fail, gauss, isInt, isList, isNum, isObj, isStr, note, rngFor, weightedPick } from "./common.js";

export const STOCKS = [
  { sym: "NOVA", name: "Nova Systems", sector: "tech", price: 120, mu: 0.0005, sigma: 0.022 },
  { sym: "PIXL", name: "Pixelworks", sector: "tech", price: 45, mu: 0.0004, sigma: 0.032 },
  { sym: "OILX", name: "Oleum Energy", sector: "energy", price: 70, mu: 0.0003, sigma: 0.019 },
  { sym: "SOLR", name: "Solara Power", sector: "energy", price: 30, mu: 0.0005, sigma: 0.03 },
  { sym: "MEDI", name: "MediCore", sector: "health", price: 95, mu: 0.0004, sigma: 0.014 },
  { sym: "GENE", name: "GeneLab", sector: "health", price: 55, mu: 0.0004, sigma: 0.03 },
  { sym: "BANK", name: "Bancorp", sector: "finance", price: 60, mu: 0.0003, sigma: 0.016 },
  { sym: "PAYM", name: "PayMe", sector: "finance", price: 85, mu: 0.0005, sigma: 0.023 },
];
export const SECTORS = ["tech", "energy", "health", "finance"];
export const FEE = 0.001;
export const SHORT_MARGIN = 0.5;
export const MARGIN_CALL = 0.25;
const VOL = { easy: 0.8, normal: 1, hard: 1.3 };
const WARMUP = 30;
export const MAX_QTY = 1e6;
const GOOD = ["{s} sector surges on strong earnings.", "New regulation favors {s} companies.", "Analysts upgrade the whole {s} sector."];
const BAD = ["{s} sector slides on weak guidance.", "Regulators investigate {s} companies.", "Analysts downgrade the {s} sector."];

export const equity = (s) => Math.round((s.cash + STOCKS.reduce((a, st) => a + (s.pos[st.sym] ?? 0) * s.prices[st.sym], 0)) * 100) / 100;
export const shortExposure = (s) => STOCKS.reduce((a, st) => a + Math.max(0, -(s.pos[st.sym] ?? 0)) * s.prices[st.sym], 0);
export const stockScore = (s) => Math.max(0, Math.round(equity(s) - s.startCash));
export const sectorDrift = (s, sector) => s.events.reduce((a, e) => a + (e.sector === sector || e.sector === "all" ? e.drift : 0), 0);

function nextPrices(s, day, vol, withEvents) {
  const market = gauss(rngFor(s.seed, day, 99));
  const out = {};
  STOCKS.forEach((st, i) => {
    const z = 0.5 * market + Math.sqrt(0.75) * gauss(rngFor(s.seed, day, i));
    const sigma = st.sigma * vol;
    const drift = st.mu + (withEvents ? sectorDrift(s, st.sector) : 0);
    out[st.sym] = Math.max(0.5, Math.round(s.prices[st.sym] * Math.exp(drift - 0.5 * sigma * sigma + sigma * z) * 100) / 100);
  });
  return out;
}

export function createGame({ settings = {}, seed = 1 } = {}) {
  const difficulty = VOL[settings.difficulty] ? settings.difficulty : "normal";
  const startCash = Number(settings.startingCash) || 10000;
  const s = {
    v: 1, kind: "stock", seed, difficulty, day: 0, days: Number(settings.days) || 60, startCash, cash: startCash,
    prices: Object.fromEntries(STOCKS.map((st) => [st.sym, st.price])), hist: Object.fromEntries(STOCKS.map((st) => [st.sym, [st.price]])),
    pos: {}, avg: {}, events: [], news: [], realized: 0, trades: 0, over: null, notice: null,
  };
  for (let d = -WARMUP; d < 0; d++) {
    s.prices = nextPrices(s, d, VOL[difficulty], false);
    for (const st of STOCKS) s.hist[st.sym].push(s.prices[st.sym]);
  }
  return s;
}

const check = (s, sym, qty) => {
  if (s.over) return "The run is over.";
  if (!s.prices[sym]) return "Unknown stock.";
  if (!Number.isSafeInteger(qty) || qty <= 0 || qty > MAX_QTY) return `Enter a whole number of shares up to ${MAX_QTY.toLocaleString("en-US")}.`;
  return null;
};
// Reject any trade that would leave cash or equity non-finite.
const sound = (s) => Number.isFinite(s.cash) && Number.isFinite(equity(s));

export function buy(state, sym, qty) {
  const err = check(state, sym, qty);
  if (err) return fail(state, err);
  const held = state.pos[sym] ?? 0;
  if (held < 0 && qty > -held) return fail(state, `You are short ${-held}; cover at most that many.`);
  const price = state.prices[sym];
  const cost = qty * price * (1 + FEE);
  if (cost > state.cash + 1e-9) return fail(state, "Not enough cash.");
  const s = clone(state);
  s.cash = Math.round((s.cash - cost) * 100) / 100;
  // Short proceeds plus the margin stay reserved as collateral, so new longs cannot be bought with them.
  if (held >= 0 && s.cash < (1 + SHORT_MARGIN) * shortExposure(s) - 1e-9) return fail(state, "Cash is reserved as margin for your short positions.");
  if (held < 0) {
    s.realized += (s.avg[sym] - price) * qty - qty * price * FEE;
  } else {
    s.avg[sym] = (held * (s.avg[sym] ?? 0) + qty * price) / (held + qty);
  }
  s.pos[sym] = held + qty;
  if (s.pos[sym] === 0) {
    delete s.pos[sym];
    delete s.avg[sym];
  }
  if (!sound(s)) return fail(state, "Trade is too large.");
  s.trades += 1;
  return note(s, `${held < 0 ? "Covered" : "Bought"} ${qty} ${sym} at ${price.toFixed(2)}.`);
}

export function sell(state, sym, qty) {
  const err = check(state, sym, qty);
  if (err) return fail(state, err);
  const held = state.pos[sym] ?? 0;
  if (qty > held) return fail(state, `You only own ${Math.max(0, held)} shares.`);
  const price = state.prices[sym];
  const s = clone(state);
  const proceeds = qty * price * (1 - FEE);
  s.cash = Math.round((s.cash + proceeds) * 100) / 100;
  s.realized += (price - s.avg[sym]) * qty - qty * price * FEE;
  s.pos[sym] = held - qty;
  if (s.pos[sym] === 0) {
    delete s.pos[sym];
    delete s.avg[sym];
  }
  if (!sound(s)) return fail(state, "Trade is too large.");
  s.trades += 1;
  return note(s, `Sold ${qty} ${sym} at ${price.toFixed(2)}.`);
}

export function shortSell(state, sym, qty) {
  const err = check(state, sym, qty);
  if (err) return fail(state, err);
  const held = state.pos[sym] ?? 0;
  if (held > 0) return fail(state, "Sell your long position before shorting.");
  const price = state.prices[sym];
  const s = clone(state);
  s.cash = Math.round((s.cash + qty * price * (1 - FEE)) * 100) / 100;
  s.avg[sym] = (-held * (s.avg[sym] ?? 0) + qty * price) / (-held + qty);
  s.pos[sym] = held - qty;
  if (!sound(s)) return fail(state, "Trade is too large.");
  if (equity(s) < SHORT_MARGIN * shortExposure(s)) return fail(state, "Short rejected: it needs 50% margin against your equity.");
  s.trades += 1;
  return note(s, `Shorted ${qty} ${sym} at ${price.toFixed(2)}.`);
}

export function maxAffordable(state, sym) {
  const unit = state.prices[sym] * (1 + FEE);
  if ((state.pos[sym] ?? 0) < 0) return Math.max(0, Math.min(-state.pos[sym], Math.floor(state.cash / unit)));
  const free = state.cash - (1 + SHORT_MARGIN) * shortExposure(state);
  return Math.max(0, Math.min(MAX_QTY, Math.floor(free / unit)));
}

function rollNews(s) {
  const rnd = rngFor(s.seed, s.day, 55);
  if (rnd() >= 0.32) return;
  const sector = weightedPick(rnd, [...SECTORS.map((x) => [x, 1]), ["all", 0.4]]);
  const up = rnd() < 0.5;
  const magnitude = rnd.range(0.008, 0.02);
  const label = sector === "all" ? "Market" : sector[0].toUpperCase() + sector.slice(1);
  const text = sector === "all" ? (up ? "Central bank signals a friendly stance; markets rally." : "Recession fears spook the whole market.") : rnd.pick(up ? GOOD : BAD).replace("{s}", label);
  const event = { sector, drift: Math.round((up ? magnitude : -magnitude) * 10000) / 10000, daysLeft: rnd.int(3, 6) };
  s.events.push(event);
  s.news.unshift({ day: s.day, sector, up, text });
  s.news = s.news.slice(0, 8);
}

export function tickDay(state) {
  if (state.over) return state;
  const s = clone(state);
  s.day += 1;
  s.prices = nextPrices(s, s.day, VOL[s.difficulty], true);
  for (const st of STOCKS) s.hist[st.sym].push(s.prices[st.sym]);
  s.events = s.events.map((e) => ({ ...e, daysLeft: e.daysLeft - 1 })).filter((e) => e.daysLeft > 0);
  let msg = null;
  let wiped = false;
  if (shortExposure(s) > 0 && equity(s) < MARGIN_CALL * shortExposure(s)) {
    for (const st of STOCKS) {
      const p = s.pos[st.sym] ?? 0;
      if (p < 0) {
        s.cash -= -p * s.prices[st.sym] * (1 + 0.02);
        delete s.pos[st.sym];
        delete s.avg[st.sym];
      }
    }
    msg = "Margin call: your short positions were force-covered with a 2% penalty.";
    // Cash never goes below zero: liquidate longs to cover the loss, and any remainder wipes the account out.
    for (const st of STOCKS) {
      const p = s.pos[st.sym] ?? 0;
      if (s.cash >= 0) break;
      if (p > 0) {
        s.cash += p * s.prices[st.sym] * (1 - FEE);
        delete s.pos[st.sym];
        delete s.avg[st.sym];
      }
    }
    if (s.cash < 0) {
      s.cash = 0;
      wiped = true;
    }
    s.cash = Math.round(s.cash * 100) / 100;
  }
  rollNews(s);
  const eq = equity(s);
  if (wiped || eq <= s.startCash * 0.05) {
    s.over = { completed: false, summary: `Wiped out on day ${s.day}.` };
  } else if (s.day >= s.days) {
    const gain = Math.round(eq - s.startCash);
    s.over = { completed: eq >= s.startCash * 1.15, summary: `Portfolio $${Math.round(eq).toLocaleString("en-US")} (${gain >= 0 ? "+" : ""}${gain}) after ${s.days} days.` };
  }
  return msg ? { ...s, notice: { type: "warn", text: msg } } : { ...s, notice: null };
}

const START_CASH = [5000, 10000, 50000];
const DAYS = [30, 60, 90];

// Saved snapshots may be any JSON from the server: accept only a well-formed, still-running stock run.
export function validate(s) {
  if (!baseValid(s, "stock") || !(s.difficulty in VOL)) return false;
  if (!START_CASH.includes(s.startCash) || !DAYS.includes(s.days) || !isInt(s.day, 0, s.days - 1)) return false;
  if (!isNum(s.cash) || !isNum(s.realized) || !isInt(s.trades)) return false;
  if (!isObj(s.prices) || !isObj(s.hist) || !isObj(s.pos) || !isObj(s.avg)) return false;
  for (const st of STOCKS) {
    if (!isNum(s.prices[st.sym]) || s.prices[st.sym] <= 0) return false;
    const h = s.hist[st.sym];
    if (!isList(h, 300) || h.length < 1 || !h.every((p) => isNum(p) && p > 0)) return false;
  }
  for (const [sym, q] of Object.entries(s.pos)) {
    if (!STOCKS.some((x) => x.sym === sym) || !Number.isSafeInteger(q) || q === 0 || Math.abs(q) > MAX_QTY || !isNum(s.avg[sym])) return false;
  }
  if (!Object.keys(s.avg).every((k) => k in s.pos)) return false;
  if (!isList(s.events, 50) || !s.events.every((e) => isObj(e) && (SECTORS.includes(e.sector) || e.sector === "all") && isNum(e.drift) && isInt(e.daysLeft, 1, 100))) return false;
  if (!isList(s.news, 8) || !s.news.every((n) => isObj(n) && isInt(n.day) && isStr(n.sector) && typeof n.up === "boolean" && isStr(n.text))) return false;
  return Number.isFinite(equity(s));
}
