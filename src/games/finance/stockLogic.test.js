import assert from "node:assert/strict";
import { test } from "node:test";
import { STOCKS, buy, createGame, equity, maxAffordable, sell, shortSell, stockScore, tickDay } from "./stockLogic.js";

const make = (settings = {}, seed = 3) => createGame({ settings, seed });

test("prices are deterministic for a seed and always positive", () => {
  let a = make();
  let b = make();
  for (let i = 0; i < 40; i++) {
    a = tickDay(a);
    b = tickDay(b);
  }
  assert.deepEqual(a.prices, b.prices);
  assert.ok(Object.values(a.prices).every((p) => p > 0));
  assert.notDeepEqual(make({}, 4).prices, make({}, 5).prices);
});

test("buying converts cash to shares and cannot exceed cash", () => {
  const s = make();
  const r = buy(s, "NOVA", 10);
  assert.equal(r.pos.NOVA, 10);
  assert.ok(r.cash < s.cash - 1200 * 0.99);
  assert.equal(buy(s, "NOVA", maxAffordable(s, "NOVA") + 1).notice.type, "error");
  assert.equal(buy(s, "NOVA", 1.5).notice.type, "error");
});

test("selling needs shares and round trips cost only fees", () => {
  const s = make();
  assert.equal(sell(s, "NOVA", 1).notice.type, "error");
  const r = sell(buy(s, "NOVA", 20), "NOVA", 20);
  assert.equal(r.pos.NOVA, undefined);
  assert.ok(s.cash - r.cash > 0 && s.cash - r.cash < 10);
});

test("a short profits when the price falls and loses when it rises", () => {
  let s = shortSell(make(), "PIXL", 100);
  assert.equal(s.pos.PIXL, -100);
  const base = equity(s);
  const down = { ...s, prices: { ...s.prices, PIXL: s.prices.PIXL * 0.8 } };
  const up = { ...s, prices: { ...s.prices, PIXL: s.prices.PIXL * 1.2 } };
  assert.ok(equity(down) > base && equity(up) < base);
  assert.equal(shortSell(make({ startingCash: 5000 }), "NOVA", 1000).notice.type, "error");
});

test("covering a short realizes the profit into cash", () => {
  const s = shortSell(make(), "OILX", 50);
  const dropped = { ...s, prices: { ...s.prices, OILX: s.prices.OILX * 0.9 } };
  const covered = buy(dropped, "OILX", 50);
  assert.equal(covered.pos.OILX, undefined);
  assert.ok(covered.realized > 0 && covered.cash > make().cash);
  assert.equal(buy(s, "OILX", 60).notice.type, "error");
});

test("equity is conserved by trading except for fees", () => {
  const s = make();
  const r = buy(s, "MEDI", 30);
  assert.ok(Math.abs(equity(r) - equity(s)) < 0.003 * 30 * s.prices.MEDI + 1e-6);
});

test("sector news changes the sector drift and the run ends on the last day", () => {
  let s = make({ days: 30 });
  let sawNews = false;
  while (!s.over) {
    s = tickDay(s);
    if (s.news.length) sawNews = true;
  }
  assert.ok(sawNews);
  assert.equal(s.day, 30);
  assert.equal(typeof s.over.completed, "boolean");
  assert.equal(tickDay(s), s);
});

test("score is the portfolio gain and snapshots round-trip", () => {
  const s = make();
  assert.equal(stockScore(s), 0);
  assert.equal(stockScore({ ...s, cash: s.cash + 750 }), 750);
  const r = tickDay(buy(s, "NOVA", 5));
  assert.deepEqual(tickDay(JSON.parse(JSON.stringify(r))), tickDay(r));
  assert.equal(STOCKS.length, 8);
});

test("share quantity must be a safe integer within bounds", () => {
  const s = make();
  for (const q of [1e308, 1e6 + 1, 2 ** 60, 0, -1, 1.5, NaN]) {
    assert.equal(buy(s, "NOVA", q).notice.type, "error");
    assert.equal(shortSell(s, "NOVA", q).notice.type, "error");
    assert.equal(sell(s, "NOVA", q).notice.type, "error");
  }
});

test("short proceeds are reserved and cannot fund long positions", () => {
  const s = shortSell(make(), "NOVA", 40);
  const r = buy(s, "PIXL", maxAffordable(s, "PIXL") + 1);
  assert.equal(r.notice.type, "error");
  assert.ok(equity(buy(s, "PIXL", maxAffordable(s, "PIXL"))) > 0);
});

test("a margin call never leaves cash below zero", () => {
  let s = shortSell(make({ startingCash: 5000 }), "NOVA", 20);
  s = { ...s, prices: { ...s.prices, NOVA: s.prices.NOVA * 6 } };
  const r = tickDay(s);
  assert.ok(r.cash >= 0);
  assert.equal(r.pos.NOVA, undefined);
});

test("saved snapshots are validated", async () => {
  const { validate } = await import("./stockLogic.js");
  const { isSaved } = await import("./common.js");
  const s = make();
  assert.equal(isSaved(JSON.parse(JSON.stringify(s)), "stock", validate), true);
  for (const bad of [{ v: 1, kind: "stock" }, { ...s, prices: {} }, { ...s, pos: { NOVA: 1e308 } }, { ...s, days: 7 }, { ...s, hist: null }, { ...s, cash: null }, { ...s, events: [{}] }]) {
    assert.equal(isSaved(bad, "stock", validate), false);
  }
});
