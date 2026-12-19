import assert from "node:assert/strict";
import { test } from "node:test";
import { createRandom } from "../../platform/random.js";
import cityBuilder, { create as createGame } from "./cityBuilder.js";
import {
  createCity, evaluate, isBankrupt, place, restore, scoreOf, serialize, tickMonth, tileAt, totalMonths,
} from "./cityLogic.js";

const flat = (extra = {}) => createCity({ size: "small", terrain: "plains", difficulty: "normal", years: 5, random: createRandom(1), ...extra });

// Lays out rows of houses/shops/factories around horizontal roads.
function buildDistrict(city, { houses = 8, shops = 2, factories = 1, plants = 1 } = {}) {
  for (let x = 1; x < 19; x++) place(city, "road", x, 5);
  let hx = 1;
  for (let i = 0; i < houses; i++) place(city, "house", hx++, 4);
  hx = 1;
  for (let i = 0; i < shops; i++) place(city, "shop", hx++, 6);
  for (let i = 0; i < factories; i++) place(city, "factory", hx++, 6);
  for (let i = 0; i < plants; i++) place(city, "power", hx++, 6);
}

test("placing deducts cost, rejects occupied tiles and insufficient budget", () => {
  const c = flat();
  const before = c.budget;
  assert.equal(place(c, "road", 2, 2).ok, true);
  assert.equal(c.budget, before - 10);
  assert.deepEqual(place(c, "house", 2, 2), { ok: false, reason: "Tile occupied" });
  c.budget = 5;
  assert.equal(place(c, "house", 3, 3).reason, "Not enough budget");
  assert.equal(place(c, "house", -1, 3).ok, false);
});

test("roads can bridge water, buildings cannot, bulldozing restores water and refunds half", () => {
  const c = flat({ terrain: "lakes" });
  const wi = c.tiles.indexOf("~");
  const [x, y] = [wi % c.cols, Math.floor(wi / c.cols)];
  assert.equal(place(c, "house", x, y).ok, false);
  const before = c.budget;
  assert.equal(place(c, "road", x, y).ok, true);
  assert.equal(tileAt(c, x, y), "b");
  assert.equal(place(c, "bulldoze", x, y).ok, true);
  assert.equal(tileAt(c, x, y), "~");
  assert.equal(c.budget, before - 30 + 15);
});

test("buildings without an adjacent road do not count as connected", () => {
  const c = flat();
  place(c, "house", 5, 5);
  assert.equal(evaluate(c).capacity, 0);
  assert.equal(evaluate(c).disconnected.length, 1);
  place(c, "road", 5, 6);
  assert.equal(evaluate(c).capacity, 4);
});

test("power shortage reduces the power ratio and jobs", () => {
  const c = flat();
  buildDistrict(c, { houses: 8, shops: 2, factories: 2, plants: 0 });
  assert.equal(evaluate(c).powerRatio, 0);
  assert.equal(evaluate(c).jobs, 0);
  place(c, "power", 15, 6);
  const s = evaluate(c);
  assert.equal(s.powerRatio, 1);
  assert.equal(s.jobs, 2 * 6 + 2 * 14);
});

test("a powered, connected district grows population and earns money", () => {
  const c = flat();
  buildDistrict(c);
  const rnd = createRandom(3);
  for (let i = 0; i < 24; i++) tickMonth(c, rnd);
  assert.ok(c.pop > 10, `pop ${c.pop}`);
  assert.ok(c.pop <= evaluate(c).capacity);
  assert.equal(c.month, 24);
});

test("parks raise happiness, factories next to houses lower it", () => {
  const base = flat();
  buildDistrict(base, { houses: 4, shops: 1, factories: 0, plants: 1 });
  const rnd = createRandom(2);
  tickMonth(base, rnd);
  const withPark = flat();
  buildDistrict(withPark, { houses: 4, shops: 1, factories: 0, plants: 1 });
  place(withPark, "park", 2, 3);
  tickMonth(withPark, createRandom(2));
  assert.ok(withPark.happiness > base.happiness);
  const smoggy = flat();
  buildDistrict(smoggy, { houses: 4, shops: 1, factories: 0, plants: 1 });
  place(smoggy, "factory", 2, 3);
  tickMonth(smoggy, createRandom(2));
  assert.ok(smoggy.happiness < base.happiness);
});

test("overspending for six months in a row means bankruptcy", () => {
  const c = flat();
  for (let x = 0; x < 20; x++) place(c, "power", x, 0);
  c.budget = -1;
  const rnd = createRandom(4);
  for (let i = 0; i < 6; i++) tickMonth(c, rnd);
  assert.equal(isBankrupt(c), true);
});

test("score combines population, happiness and savings", () => {
  const c = flat();
  c.pop = 100.9;
  c.happiness = 50;
  c.budget = 250;
  assert.equal(scoreOf(c), 100 + 5);
  c.happiness = 100;
  assert.equal(scoreOf(c), 150 + 5);
  c.budget = 1e6;
  assert.equal(scoreOf(c), 150 + 200);
});

test("the same seed produces the same city; snapshots round-trip", () => {
  const run = () => {
    const rnd = createRandom(99);
    const c = createCity({ size: "medium", terrain: "river", years: 3, random: rnd });
    buildDistrict(c);
    for (let i = 0; i < 30; i++) tickMonth(c, rnd);
    return c;
  };
  const a = run(), b = run();
  assert.deepEqual(a, b);
  assert.deepEqual(restore(JSON.parse(JSON.stringify(serialize(a)))), a);
});

test("game ends after the allotted years and completes only when the target was reached", () => {
  const g = createGame({ settings: { size: "small", years: 10, difficulty: "easy" }, random: createRandom(5) });
  const input = { pointer: { x: 0, y: 0, down: false, clicked: false, inside: false }, pressed: {}, down: {} };
  g.city.reachedTarget = true;
  for (let i = 0; i < 60 * 130 && !g.over; i++) g.update(1 / 60, input);
  assert.ok(g.over);
  assert.equal(g.city.month, totalMonths(g.city));
  assert.equal(g.over.completed, true);
  const g2 = createGame({ settings: { size: "small", years: 10 }, random: createRandom(5) });
  for (let i = 0; i < 60 * 130 && !g2.over; i++) g2.update(1 / 60, input);
  assert.equal(g2.over.completed, false);
});

test("clicking a palette button selects the tool and clicking the map builds", () => {
  const g = createGame({ settings: { size: "small" }, random: createRandom(5) });
  const click = (x, y) => ({ pointer: { x, y, down: true, clicked: true, inside: true }, pressed: {}, down: {} });
  g.update(1 / 60, click(700, 50 + 33 * 1 + 10)); // second button: house
  assert.equal(g.ui.tool, "house");
  g.update(1 / 60, click(30 * 3 + 5, 30 * 3 + 5));
  assert.equal(tileAt(g.city, 3, 3), "h");
  assert.equal(typeof g.snapshot().city.tiles, "string");
  const again = createGame({ saved: JSON.parse(JSON.stringify(g.snapshot())), settings: { size: "small" }, random: createRandom(5) });
  assert.equal(tileAt(again.city, 3, 3), "h");
  assert.equal(again.ui.tool, "house");
});

test("a reasonable player layout can reach the normal-difficulty target", () => {
  const rnd = createRandom(7);
  const c = createCity({ size: "medium", terrain: "plains", difficulty: "normal", years: 15, random: rnd });
  // Rows of road every 3 tiles with a building on each side; power plants added whenever demand nears supply.
  const rows = [1, 4, 7, 10, 13, 16, 19];
  const slots = [];
  for (const y of rows) {
    for (let x = 1; x < 24; x++) {
      if (y > 1) slots.push([x, y, y - 1]);
      if (y < 19) slots.push([x, y, y + 1]);
    }
  }
  const kindOf = (n) => (n % 8 === 3 ? "shop" : n % 8 === 6 ? "factory" : n % 16 === 7 ? "park" : "house");
  const price = { house: 50, shop: 90, factory: 140, park: 60 };
  let next = 0;
  for (let month = 0; month < 15 * 12; month++) {
    const s = evaluate(c);
    if ((s.counts.p === 0 || s.demand > s.supply * 0.9) && c.budget >= 340) {
      const slot = slots.find(([x, , py]) => tileAt(c, x, py) === ".");
      if (slot) { if (tileAt(c, slot[0], slot[1]) !== "r") place(c, "road", slot[0], slot[1]); place(c, "power", slot[0], slot[2]); }
    }
    while (next < slots.length) {
      const [x, y, py] = slots[next];
      if (tileAt(c, x, py) !== ".") { next++; continue; }
      const kind = kindOf(next);
      if (c.budget < price[kind] + 130) break;
      if (tileAt(c, x, y) !== "r") place(c, "road", x, y);
      place(c, kind, x, py);
      next++;
    }
    tickMonth(c, rnd);
  }
  assert.ok(c.reachedTarget, `pop ${Math.floor(c.pop)} happiness ${c.happiness} budget ${Math.round(c.budget)}`);
  assert.ok(!isBankrupt(c));
  assert.ok(scoreOf(c) >= 400);
});

test("module shape", () => {
  assert.equal(typeof cityBuilder.create, "function");
  assert.equal(cityBuilder.width, 800);
});

test("restore rejects garbage and partial saves; the game falls back to a fresh city", () => {
  const good = JSON.parse(JSON.stringify(serialize(flat())));
  assert.ok(restore(good));
  for (const g of [null, 3, "x", [], {}, { tiles: "..." }]) assert.equal(restore(g), null);
  for (const bad of [{ cols: 7 }, { tiles: "z".repeat(good.cols * good.rows) }, { tiles: "." }, { pop: NaN }, { budget: "9" }, { tax: 99 }, { month: -1 }, { years: 0 }, { event: { kind: "x", monthsLeft: 2 } }]) {
    assert.equal(restore({ ...good, ...bad }), null, JSON.stringify(bad));
  }
  for (const g of [null, { city: {} }, { city: { ...good, pop: Infinity }, tool: "zzz", acc: "no" }]) {
    const game = createGame({ saved: g, settings: { size: "small" }, random: createRandom(1) });
    assert.ok(game.city.tiles.length > 0);
    assert.equal(game.ui.tool, "road");
    assert.equal(game.ui.acc, 0);
  }
});

test("a touch tap builds even when pointer.inside is false", () => {
  const g = createGame({ settings: { size: "small" }, random: createRandom(1) });
  const before = g.city.budget;
  g.update(1 / 60, { pointer: { x: 5, y: 5, down: true, clicked: true, inside: false }, pressed: {}, down: {} });
  assert.ok(g.city.budget < before);
});
