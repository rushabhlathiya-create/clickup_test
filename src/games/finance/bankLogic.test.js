import assert from "node:assert/strict";
import { test } from "node:test";
import { approveLoan, bankScore, borrowCentral, capitalRatio, createGame, denyLoan, endQuarter, equityOf, loanBook, repayCentral, reserveNeed, setDepositRate, setSpread } from "./bankLogic.js";

const make = (settings = {}, seed = 5) => createGame({ settings, seed });
const calm = (s) => ({ ...s, macro: null });

test("balance sheet balances at the start", () => {
  const s = make();
  assert.equal(s.reserves + loanBook(s), s.deposits + s.borrowed + equityOf(s));
  assert.equal(s.startEquity, 1500);
  assert.ok(s.queue.length >= 3);
});

test("approving a loan moves reserves into the loan book without changing equity", () => {
  const s = calm(make());
  const app = s.queue[0];
  const r = approveLoan(s, app.id);
  assert.equal(r.reserves, s.reserves - app.amount);
  assert.equal(loanBook(r), loanBook(s) + app.amount);
  assert.equal(equityOf(r), equityOf(s));
  assert.equal(r.queue.length, s.queue.length - 1);
});

test("loans are refused when reserves or capital would be breached", () => {
  const s = calm(make());
  const app = { ...s.queue[0], amount: 400 };
  const lowReserves = { ...s, queue: [app], reserves: reserveNeed(s) + 100 };
  assert.equal(approveLoan(lowReserves, app.id).notice.type, "error");
  const thin = { ...s, queue: [app], deposits: 10600, reserves: 3000 };
  assert.ok(equityOf(thin) / (loanBook(thin) + 400) < 0.08);
  assert.equal(approveLoan(thin, app.id).notice.type, "error");
});

test("denying removes the application and rates are validated", () => {
  const s = make();
  assert.equal(denyLoan(s, s.queue[0].id).queue.length, s.queue.length - 1);
  assert.equal(setSpread(s, 0.5).notice.type, "error");
  assert.equal(setDepositRate(s, 0.5).notice.type, "error");
  assert.equal(setSpread(s, 0.06).spread, 0.06);
});

test("central bank borrowing adds reserves and has a limit", () => {
  const s = make();
  const b = borrowCentral(s, 1000);
  assert.equal(b.reserves, s.reserves + 1000);
  assert.equal(equityOf(b), equityOf(s));
  assert.equal(borrowCentral(b, 5000).notice.type, "error");
  assert.equal(repayCentral(b, 1000).borrowed, 0);
});

test("a quarter earns interest and records profit equal to the equity change", () => {
  const s = calm(make({}, 2));
  const r = endQuarter(s);
  const h = r.history[0];
  assert.equal(h.profit, equityOf(r) - s.startEquity);
  assert.equal(r.quarter, 2);
});

test("a bank run forces loan sales when liquidity is short", () => {
  let s = make({}, 9);
  s = { ...s, macro: { id: "run", left: 1, defaultMult: 1, text: "run" }, reserves: 1100, deposits: 9500, depositRate: 0.0 };
  const r = endQuarter(s);
  assert.ok(r.history[0].forced || r.over);
});

test("insolvency ends the run and scores zero", () => {
  let s = calm(make());
  s = { ...s, reserves: 0, deposits: 12000 };
  const r = endQuarter(s);
  assert.ok(r.over && !r.over.completed);
  assert.equal(bankScore(r), 0);
});

test("surviving all quarters ends with a summary; deterministic; snapshot round-trips", () => {
  const run = (seed) => {
    let s = make({ quarters: 6 }, seed);
    while (!s.over) s = endQuarter(s);
    return s;
  };
  const a = run(4);
  assert.ok(a.over && typeof a.over.summary === "string");
  assert.deepEqual(a.history, run(4).history);
  const mid = endQuarter(make({}, 4));
  assert.deepEqual(endQuarter(JSON.parse(JSON.stringify(mid))), endQuarter(mid));
  assert.ok(capitalRatio(a) !== undefined);
});

test("saved snapshots are validated", async () => {
  const { validate } = await import("./bankLogic.js");
  const { isSaved } = await import("./common.js");
  const s = make();
  assert.equal(isSaved(JSON.parse(JSON.stringify(s)), "bank", validate), true);
  for (const bad of [{ v: 1, kind: "bank" }, { ...s, loans: null }, { ...s, queue: [{}] }, { ...s, quarters: 5 }, { ...s, reserves: "1" }, { ...s, macro: { id: "x" } }, { ...s, borrowed: 1e9 }]) {
    assert.equal(isSaved(bad, "bank", validate), false);
  }
});
