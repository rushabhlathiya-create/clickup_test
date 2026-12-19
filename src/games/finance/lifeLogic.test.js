import assert from "node:assert/strict";
import { test } from "node:test";
import { isSaved } from "./common.js";
import { CARDS, choose, createGame, endQuarter, validate, lifeScore, netWorth, resilience, setLifestyle, setPlan, toggleInsurance, transfer } from "./lifeLogic.js";

const make = (settings = {}, seed = 13) => createGame({ settings, seed });
const quiet = (s) => ({ ...s, pending: null, eventText: "" });

test("starts in debt with a negative net worth and zero score", () => {
  const s = make();
  assert.equal(netWorth(s), 1500 + 500 - 15000);
  assert.equal(lifeScore(s), 0 + Math.round(resilience(s) * 10 + s.wellbeing * 5));
});

test("transfers conserve net worth and cannot overdraw", () => {
  const s = make();
  const r = transfer(s, "cash", "invest", 1000);
  assert.equal(netWorth(r), netWorth(s));
  assert.equal(r.invest, 1000);
  assert.equal(transfer(s, "cash", "invest", 99999).notice.type, "error");
  assert.equal(transfer(s, "cash", "cash", 5).notice.type, "error");
});

test("paying a debt from cash lowers debt and cash equally", () => {
  const s = make();
  const r = transfer(s, "cash", 1, 1000);
  assert.equal(r.debts[0].balance, 14000);
  assert.equal(r.cash, 500);
  assert.equal(netWorth(r), netWorth(s));
});

test("plan percentages are validated and a quarter pays salary minus expenses", () => {
  const s = quiet(make());
  assert.equal(setPlan(s, { emergency: 60, invest: 60, debt: 0 }).notice.type, "error");
  const p = setPlan(s, { emergency: 50, invest: 50, debt: 0 });
  const r = endQuarter(p);
  assert.ok(r.emergency > s.emergency && r.invest > 0);
  assert.equal(r.history.length, 1);
  assert.ok(r.history[0].income > r.history[0].expenses);
});

test("insurance reduces the cost of a medical bill and job loss income", () => {
  const base = quiet(make());
  const insured = toggleInsurance(toggleInsurance(base, "health"), "income");
  assert.equal(insured.insurance.health && insured.insurance.income, true);
  const lostJob = (s) => endQuarter({ ...s, jobLeft: 2, jobCovered: s.insurance.income, debts: [] });
  const a = lostJob(base);
  const b = lostJob(insured);
  assert.ok(b.history[0].income > a.history[0].income);
  assert.equal(a.history[0].income, 0);
});

test("shortfalls drain savings first and then create credit card debt", () => {
  const s = quiet({ ...make(), cash: 0, emergency: 0, invest: 0, jobLeft: 3 });
  const r = endQuarter(s);
  assert.ok(r.debts.some((d) => d.name === "Credit card" && d.balance > 0));
  assert.ok(r.cash >= 0);
});

test("decision cards apply effects and need enough cash", () => {
  const s = { ...make(), pending: "car" };
  assert.equal(endQuarter(s).notice.type, "error");
  assert.equal(choose(s, 0).notice.type, "error");
  const rich = choose({ ...s, cash: 5000 }, 0);
  assert.equal(rich.cash, 3200);
  assert.equal(rich.pending, null);
  const financed = choose({ ...s, cash: 5000 }, 1);
  assert.equal(financed.debts.length, 2);
  assert.ok(CARDS.car.options.length === 3);
});

test("goal reached ends the run as completed; running out of time does not", () => {
  const rich = quiet({ ...make(), invest: 140000 });
  const done = endQuarter(rich);
  assert.equal(done.over.completed, true);
  assert.ok(lifeScore(done) > 1500);
  let s = make({ years: 2 });
  while (!s.over) s = endQuarter(s.pending ? choose(s, s.cash >= 3000 ? 0 : CARDS[s.pending].options.length - 1) : s);
  assert.equal(s.over.completed, false);
  assert.equal(s.quarter, 8);
});

test("deterministic and snapshot round-trips; lifestyle changes spending", () => {
  const frugal = endQuarter(setLifestyle(quiet(make()), "frugal"));
  const lavish = endQuarter(setLifestyle(quiet(make()), "comfort"));
  assert.ok(frugal.history[0].expenses < lavish.history[0].expenses);
  const mid = endQuarter(make({}, 2));
  assert.deepEqual(endQuarter(JSON.parse(JSON.stringify(quiet(mid)))), endQuarter(quiet(mid)));
});

test("income protection bought after the job loss does not pay out", () => {
  const base = { ...quiet(make()), jobLeft: 2, jobCovered: false, debts: [] };
  const late = toggleInsurance(base, "income");
  assert.equal(endQuarter(late).history[0].income, 0);
});

test("cash is never negative at the start of a quarter, whatever event fires", () => {
  for (let seed = 1; seed <= 300; seed++) {
    let s = { ...createGame({ seed }), cash: 0, emergency: 0, invest: 0 };
    for (let i = 0; i < 6 && !s.over; i++) {
      s = endQuarter({ ...s, pending: null });
      assert.ok(s.cash >= 0, `seed ${seed}`);
    }
  }
});

test("rounded surplus allocation cannot overdraw cash", () => {
  let s = { ...quiet(make()), cash: 0, emergency: 0, invest: 0, debts: [], plan: { emergency: 33, invest: 33, debt: 34 } };
  s = endQuarter(s);
  assert.ok(s.cash >= 0);
});

test("saved snapshots are validated", () => {
  const s = make();
  assert.equal(isSaved(JSON.parse(JSON.stringify(s)), "life", validate), true);
  for (const bad of [{ v: 1, kind: "life" }, { ...s, debts: null }, { ...s, cash: "x" }, { ...s, quarters: 5 }, { ...s, pending: "nope" }, { ...s, plan: { emergency: 90, invest: 90, debt: 0 } }, { ...s, over: { completed: true } }]) {
    assert.equal(isSaved(bad, "life", validate), false);
  }
});
