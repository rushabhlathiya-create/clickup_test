import assert from "node:assert/strict";
import { test } from "node:test";
import {
  apply, createCompany, restoreCompany, CREDIT_LIMIT, DEPARTMENTS, forecast, goalOf, HIRE_FEE, INDUSTRIES, MAX_STAFF, PROJECTS, salaryBill, scoreOf, SEVERANCE, valuationOf,
} from "./businessLogic.js";

const make = (extra = {}) => createCompany({ industry: "software", difficulty: "normal", quarters: 8, seed: 42, ...extra });
const endQ = (s) => apply(s, { type: "endQuarter" });

test("hiring costs a fee and raises the payroll; firing costs severance; limits apply", () => {
  let s = make();
  const cash = s.cash, bill = salaryBill(s);
  s = apply(s, { type: "hire", dept: "sales" });
  assert.equal(s.staff.sales, 2);
  assert.equal(s.cash, cash - HIRE_FEE);
  assert.equal(salaryBill(s), bill + DEPARTMENTS.sales.salary);
  s = apply(s, { type: "fire", dept: "sales" });
  assert.equal(s.cash, cash - HIRE_FEE - SEVERANCE);
  const last = apply(s, { type: "fire", dept: "sales" });
  assert.equal(last.rejected, true);
  assert.equal(last.staff.sales, 1);
  const full = { ...s, staff: { ...s.staff, ops: MAX_STAFF } };
  assert.equal(apply(full, { type: "hire", dept: "ops" }).rejected, true);
  assert.equal(apply({ ...s, cash: 100 }, { type: "hire", dept: "rd" }).rejected, true);
});

test("price and marketing inputs are clamped to sensible ranges", () => {
  const ref = INDUSTRIES.software.refPrice;
  let s = apply(make(), { type: "price", value: 1 });
  assert.equal(s.price, ref * 0.5);
  s = apply(s, { type: "price", value: 99999 });
  assert.equal(s.price, ref * 2);
  s = apply(s, { type: "marketing", value: -50 });
  assert.equal(s.marketing, 0);
  s = apply(s, { type: "marketing", value: 1e9 });
  assert.equal(s.marketing, 30000);
});

test("only one development project at a time and it needs an engineer", () => {
  let s = apply(make(), { type: "project", id: "feature" });
  assert.equal(s.project.id, "feature");
  assert.equal(apply(s, { type: "project", id: "polish" }).rejected, true);
  s = apply(s, { type: "project", id: null });
  assert.equal(s.project, null);
  const noEng = { ...make(), staff: { rd: 0, sales: 1, ops: 1 } };
  assert.equal(apply(noEng, { type: "project", id: "polish" }).rejected, true);
});

test("ending a quarter books exactly the forecast profit into cash (no money appears or vanishes)", () => {
  let s = make();
  s.log = [];
  const f = forecast(s);
  const after = endQ(s);
  const h = after.history[0];
  assert.equal(h.profit, f.revenue - f.cogs - f.salaries - f.marketing - f.rd - f.overhead);
  // Events can change unit costs or market size, so compare against the booked numbers.
  assert.equal(Math.round(after.cash), Math.round(s.cash + h.profit));
  assert.equal(after.quarter, 1);
});

test("capacity is a bottleneck: units sold never exceed sales or operations capacity", () => {
  let s = make();
  s.staff = { rd: 1, sales: 1, ops: 1 };
  s.price = INDUSTRIES.software.refPrice * 0.5; // cheap -> huge demand
  const f = forecast(s);
  assert.ok(f.demand > f.units);
  assert.equal(f.units, Math.min(f.capacitySales, f.capacityOps));
  const more = forecast({ ...s, staff: { ...s.staff, sales: 5 } });
  assert.ok(more.units > f.units);
});

test("higher quality and lower prices win market share; competitors take the rest", () => {
  const s = make();
  const base = forecast(s).share;
  assert.ok(forecast({ ...s, quality: 80 }).share > base);
  assert.ok(forecast({ ...s, price: s.price * 0.7 }).share > base);
  assert.ok(forecast({ ...s, price: s.price * 1.6 }).share < base);
  assert.ok(base > 0 && base < 1);
});

test("a finished project raises quality and frees the slot", () => {
  let s = make();
  s.staff.rd = 10;
  s = apply(s, { type: "project", id: "polish" });
  const q = s.quality;
  s = endQ(s);
  assert.equal(s.project, null);
  assert.equal(s.quality, q + PROJECTS.polish.quality - 1);
  assert.match(s.log.join(" "), /shipped/);
});

test("the run ends after N quarters, completed only if the valuation goal is met", () => {
  let s = make({ quarters: 4 });
  for (let i = 0; i < 4; i++) s = endQ(s);
  assert.ok(s.over);
  assert.equal(s.over.completed, false);
  assert.equal(apply(s, { type: "hire", dept: "rd" }), s);
  let rich = make({ quarters: 4 });
  rich.cash = goalOf(rich) * 2;
  for (let i = 0; i < 4; i++) rich = endQ(rich);
  assert.equal(rich.over.completed, true);
});

test("running out of money below the credit line is bankruptcy", () => {
  let s = make();
  s.cash = CREDIT_LIMIT + 5000;
  s = endQ(s);
  assert.equal(s.over.completed, false);
  assert.match(s.over.summary, /Bankrupt/);
});

test("same seed and actions give identical results; state survives a JSON round trip", () => {
  const run = (seed) => {
    let s = make({ seed });
    for (let i = 0; i < 6; i++) { s = apply(s, { type: "marketing", value: 4000 + i * 1000 }); s = endQ(s); }
    return s;
  };
  assert.deepEqual(run(7), run(7));
  assert.notDeepEqual(run(7).rivals, run(8).rivals);
  const s = run(7);
  const copy = JSON.parse(JSON.stringify(s));
  assert.deepEqual(endQ(copy), endQ(s));
});

test("score is the valuation in thousands", () => {
  const s = make();
  assert.equal(scoreOf(s), Math.round(valuationOf(s) / 1000));
  s.cash = 1_000_000;
  assert.ok(scoreOf(s) >= 1000);
});

test("a profit-minded strategy beats the normal goal while doing nothing does not", () => {
  const strategy = (s) => {
    const ref = INDUSTRIES[s.industry].refPrice;
    let best = s, bestProfit = -Infinity;
    for (let m = 0.7; m <= 1.8; m += 0.05) {
      const t = apply(s, { type: "price", value: ref * m });
      const p = forecast(t).profit;
      if (p > bestProfit) { best = t; bestProfit = p; }
    }
    s = apply(best, { type: "marketing", value: s.cash > 70000 ? 8000 : 2000 });
    for (let i = 0; i < 4; i++) {
      const t = apply(s, { type: "hire", dept: "sales" });
      if (!t.rejected && forecast(t).profit - HIRE_FEE / 3 > forecast(s).profit + 1500 && s.cash > 25000) s = t;
      else break;
    }
    const f = forecast(s);
    if (f.demand > f.capacityOps && s.cash > 20000) s = apply(s, { type: "hire", dept: "ops" });
    if (!s.project && s.cash > 60000) s = apply(s, { type: "project", id: "polish" });
    return s;
  };
  let smart = make({ quarters: 12 }), idle = make({ quarters: 12 });
  while (!smart.over) smart = endQ(strategy(smart));
  while (!idle.over) idle = endQ(idle);
  assert.equal(smart.over.completed, true, smart.over.summary);
  assert.equal(idle.over.completed, false);
});

test("restoreCompany rejects garbage and partial saves", () => {
  const good = JSON.parse(JSON.stringify(make()));
  assert.ok(restoreCompany(good));
  for (const g of [null, 1, "x", [], {}, { industry: "software" }]) assert.equal(restoreCompany(g), null);
  for (const bad of [{ industry: "x" }, { difficulty: "x" }, { staff: null }, { staff: { rd: 1 } }, { rivals: undefined }, { history: {} }, { quarter: NaN }, { cash: "1" }, { project: { id: "nope", progress: 0 } }, { log: undefined }]) {
    assert.equal(restoreCompany({ ...good, ...bad }), null, JSON.stringify(bad));
  }
});
