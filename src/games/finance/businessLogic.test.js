import assert from "node:assert/strict";
import { test } from "node:test";
import { borrow, businessScore, createGame, endMonth, expectedDemand, hire, netWorth, orderStock, repay, setMarketing, setPrice, CREDIT_LIMIT } from "./businessLogic.js";

const make = (settings = {}, seed = 11) => createGame({ settings, seed });
const calm = (s) => ({ ...s, event: null });

test("starting state matches the chosen capital and difficulty", () => {
  const s = make({ startingCash: 20000, difficulty: "hard" });
  assert.equal(s.cash >= 19000, true);
  assert.equal(s.goalGain, 20000);
});

test("ordering stock moves cash into inventory and cannot overspend", () => {
  const s = calm(make());
  const r = orderStock(s, 100);
  assert.equal(r.inventory, s.inventory + 100);
  assert.equal(Math.round(r.cash), Math.round(s.cash - 900));
  assert.equal(orderStock({ ...s, cash: 100 }, 100).notice.type, "error");
  assert.equal(orderStock(s, 5000).notice.type, "error");
});

test("net worth is unchanged by buying stock or borrowing", () => {
  const s = calm(make());
  assert.equal(netWorth(orderStock(s, 200)), netWorth(s));
  assert.equal(netWorth(borrow(s, 3000)), netWorth(s));
});

test("loans respect the credit limit and repayment needs cash", () => {
  const s = calm(make());
  assert.equal(borrow(s, CREDIT_LIMIT + 1).notice.type, "error");
  const b = borrow(s, 5000);
  assert.equal(b.debt, 5000);
  assert.equal(repay({ ...b, cash: 10 }, 5000).notice.type, "error");
  assert.equal(repay(b, 2000).debt, 3000);
});

test("lower prices and marketing raise expected demand", () => {
  const s = calm(make());
  assert.ok(expectedDemand({ ...s, price: 15 }) > expectedDemand({ ...s, price: 25 }));
  assert.ok(expectedDemand(setMarketing(s, 1000)) > expectedDemand(s));
  assert.equal(setPrice(s, 2).notice.type, "error");
  assert.equal(setMarketing({ ...s, cash: 50 }, 500).notice.type, "error");
});

test("ending a month sells stock, charges costs and records the P&L", () => {
  let s = calm(orderStock(calm(make()), 200));
  const before = s.inventory;
  s = endMonth(s);
  const h = s.history[0];
  assert.ok(h.sold > 0 && s.inventory === before - h.sold);
  assert.equal(h.netIncome, Math.round(h.revenue - h.cogs - h.opex - h.interest));
  assert.equal(s.month, 2);
});

test("running out of cash is bankruptcy", () => {
  let s = calm(make({ startingCash: 5000 }));
  s = { ...s, cash: 100, staff: 3, inventory: 0 };
  s = endMonth(s);
  assert.ok(s.over && s.over.completed === false);
  assert.equal(businessScore(s), 0);
  assert.equal(hire(s).notice.type, "error");
});

test("a sensible strategy finishes the year and is deterministic", () => {
  const run = () => {
    let s = make();
    while (!s.over) {
      s = setPrice(s, 22);
      if (s.inventory < 250) s = orderStock(s, 200);
      s = endMonth(s);
    }
    return s;
  };
  const a = run();
  assert.ok(a.over);
  assert.equal(a.history.length >= 1, true);
  assert.deepEqual(a.history, run().history);
});

test("snapshot round-trips", () => {
  const s = endMonth(orderStock(make(), 100));
  const restored = JSON.parse(JSON.stringify(s));
  assert.deepEqual(endMonth(restored), endMonth(s));
});

test("saved snapshots are validated", async () => {
  const { createGame, validate } = await import("./businessLogic.js");
  const { isSaved } = await import("./common.js");
  const s = createGame({ seed: 3 });
  assert.equal(isSaved(JSON.parse(JSON.stringify(s)), "business", validate), true);
  for (const bad of [{ v: 1, kind: "business" }, { ...s, months: 7 }, { ...s, staff: 99 }, { ...s, history: [{}] }, { ...s, cash: null }, { ...s, event: { id: "x" } }, { ...s, price: 1e9 }]) {
    assert.equal(isSaved(bad, "business", validate), false);
  }
});
