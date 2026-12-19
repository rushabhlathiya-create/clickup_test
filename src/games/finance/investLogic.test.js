import assert from "node:assert/strict";
import { test } from "node:test";
import { ASSETS, REGIMES, advanceYear, createGame, investScore, setAllocation, sharpe, turnover, weightSum, yearReturns } from "./investLogic.js";

const make = (settings = {}, seed = 21) => createGame({ settings, seed });
const all = (key) => Object.fromEntries(ASSETS.map((a) => [a.key, a.key === key ? 100 : 0]));

test("allocation must be whole percentages totalling 100", () => {
  const s = make();
  assert.equal(setAllocation(s, { ...s.weights, stocks: 90 }).notice.type, "error");
  assert.equal(setAllocation(s, { ...s.weights, stocks: -5, bonds: 85 }).notice.type, "error");
  assert.equal(setAllocation(s, { ...s.weights, stocks: 40.5 }).notice.type, "error");
  const ok = setAllocation(s, all("bonds"));
  assert.equal(weightSum(ok.weights), 100);
  assert.equal(ok.notice, null);
});

test("returns are deterministic per seed, year and regime", () => {
  assert.deepEqual(yearReturns(5, 3, "boom", 1), yearReturns(5, 3, "boom", 1));
  assert.notDeepEqual(yearReturns(5, 3, "boom", 1), yearReturns(5, 4, "boom", 1));
  const r = yearReturns(5, 3, "recession", 1);
  assert.ok(Object.values(r).every((v) => v >= -0.9));
});

test("savings are nearly risk free; crypto is far more volatile than bonds", () => {
  const spread = (key) => {
    const rs = Array.from({ length: 300 }, (_, i) => yearReturns(1, i, "normal", 1)[key]);
    const m = rs.reduce((a, b) => a + b, 0) / rs.length;
    return Math.sqrt(rs.reduce((a, b) => a + (b - m) ** 2, 0) / rs.length);
  };
  assert.ok(spread("savings") < 0.01);
  assert.ok(spread("crypto") > spread("bonds") * 5);
  assert.ok(REGIMES.recession.assets.bonds[0] > 0 && REGIMES.recession.assets.stocks[0] < 0);
});

test("advancing a year applies the returns and adds the contribution after year one", () => {
  let s = make();
  s = advanceYear(s);
  assert.equal(s.year, 1);
  assert.equal(s.contributed, 100000);
  const w1 = s.wealth;
  s = advanceYear(s);
  assert.equal(s.contributed, 100000 + s.contribution);
  assert.ok(Math.abs(s.history[1].wealth - s.wealth) < 1);
  assert.ok(w1 > 0);
});

test("rebalancing costs money proportional to turnover", () => {
  let s = advanceYear(make());
  const same = advanceYear(s);
  const moved = advanceYear(setAllocation(s, all("savings")));
  assert.ok(turnover(setAllocation(s, all("savings"))) > turnover(s));
  assert.ok(moved.history[1].cost > same.history[1].cost);
});

test("the run ends after the configured number of years with a summary", () => {
  let s = make({ years: 10 });
  while (!s.over) s = advanceYear(s);
  assert.equal(s.year, 10);
  assert.equal(s.history.length, 10);
  assert.equal(typeof s.over.completed, "boolean");
  assert.equal(advanceYear(s).notice.type, "error");
});

test("score combines gains, benchmark outperformance and Sharpe; it starts at zero", () => {
  const s = make();
  assert.equal(investScore(s), 0);
  let r = s;
  for (let i = 0; i < 6; i++) r = advanceYear(r);
  assert.ok(investScore(r) >= 0);
  assert.equal(typeof sharpe(r), "number");
});

test("deterministic run and snapshot round-trip", () => {
  const run = () => {
    let s = make({}, 8);
    while (!s.over) s = advanceYear(s);
    return s.wealth;
  };
  assert.equal(run(), run());
  const mid = advanceYear(make({}, 8));
  assert.deepEqual(advanceYear(JSON.parse(JSON.stringify(mid))), advanceYear(mid));
});

test("the forecast for the next year is keyed to that year", async () => {
  const { createGame, advanceYear } = await import("./investLogic.js");
  const { rngFor } = await import("./common.js");
  const s = advanceYear(createGame({ seed: 7 }));
  const rnd = rngFor(7, 2, 2);
  const acc = { easy: 0.75, normal: 0.65, hard: 0.5 }[s.difficulty];
  assert.equal(rnd() < acc, s.forecast === s.regime);
});

test("saved snapshots are validated", async () => {
  const { createGame, validate } = await import("./investLogic.js");
  const { isSaved } = await import("./common.js");
  const s = createGame({ seed: 3 });
  assert.equal(isSaved(JSON.parse(JSON.stringify(s)), "invest", validate), true);
  for (const bad of [{ v: 1, kind: "invest" }, { ...s, weights: {} }, { ...s, years: 7 }, { ...s, history: [1] }, { ...s, wealth: null }, { ...s, regime: "x" }]) {
    assert.equal(isSaved(bad, "invest", validate), false);
  }
});
