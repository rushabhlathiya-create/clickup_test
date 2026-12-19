import assert from "node:assert/strict";
import { test } from "node:test";
import {
  apply, BUILDINGS, createColony, defenceOf, foodNeed, housing, idleWorkers, projection, raidStrength, restoreColony, scoreOf, STARVE_LIMIT,
} from "./resourceLogic.js";

const make = (extra = {}) => createColony({ days: 30, difficulty: "normal", start: "standard", events: false, seed: 9, ...extra });
const next = (s) => apply(s, { type: "next" });

test("building spends exactly its cost and is refused without materials", () => {
  let s = make();
  const wood = s.res.wood, stone = s.res.stone;
  s = apply(s, { type: "build", id: "house" });
  assert.equal(s.buildings.house, 1);
  assert.equal(s.res.wood, wood - BUILDINGS.house.cost.wood);
  assert.equal(s.res.stone, stone - BUILDINGS.house.cost.stone);
  const poor = { ...s, res: { ...s.res, stone: 0 } };
  const refused = apply(poor, { type: "build", id: "tower" });
  assert.equal(refused.rejected, true);
  assert.equal(refused.buildings.tower, 0);
  assert.deepEqual(refused.res, poor.res);
});

test("worker assignment respects idle colonists and building slots", () => {
  let s = make();
  assert.equal(idleWorkers(s), 0);
  assert.equal(apply(s, { type: "assign", job: "quarry", delta: 1 }).rejected, true);
  s = apply(s, { type: "assign", job: "lumber", delta: -1 });
  assert.equal(idleWorkers(s), 1);
  assert.equal(apply(s, { type: "assign", job: "quarry", delta: 1 }).rejected, true); // no quarry built
  s = apply(s, { type: "build", id: "quarry" });
  s = apply(s, { type: "assign", job: "quarry", delta: 1 });
  assert.equal(s.jobs.quarry, 1);
  assert.equal(idleWorkers(s), 0);
});

test("a day produces, consumes and keeps exact books", () => {
  const s = make();
  const food = s.res.food, wood = s.res.wood;
  const after = next(s);
  assert.equal(after.res.food, food + 3 * 3 - foodNeed(s));
  assert.equal(after.res.wood, wood + 3 * 5);
  assert.equal(after.day, 2);
  assert.equal(after.pop, 6); // housing is full
  const p = projection(s);
  assert.equal(p.delta.food, after.res.food - food);
});

test("food surplus plus room grows the colony, starvation shrinks it and ends the run", () => {
  let s = make();
  s = apply(s, { type: "build", id: "house" });
  s.res.food = 200;
  s = next(s);
  assert.equal(s.pop, 7);
  assert.ok(s.pop <= housing(s));
  let hungry = make();
  hungry.res.food = 0;
  hungry.jobs = { farm: 0, lumber: 0, quarry: 0, smithy: 0 };
  for (let i = 0; i < STARVE_LIMIT; i++) hungry = next(hungry);
  assert.ok(hungry.over && hungry.over.completed === false);
  assert.match(hungry.over.summary, /starv|perished/);
  assert.ok(hungry.pop < 6);
});

test("watchtowers repel raids that otherwise steal food and wood", () => {
  const raid = (towers) => {
    const s = make({ difficulty: "easy" });
    s.day = 6; // raid strength 2
    s.buildings.tower = towers;
    s.warning = "raid";
    s.res.food = 100;
    s.res.wood = 100;
    return next(s);
  };
  assert.equal(raidStrength({ ...make(), day: 6 }), 2);
  assert.equal(defenceOf({ buildings: { tower: 1 } }), 2);
  const safe = raid(1), hit = raid(0);
  assert.ok(safe.res.food > hit.res.food);
  assert.ok(safe.res.wood > hit.res.wood);
  assert.match(hit.log.join(" "), /Raid! Lost/);
  assert.match(safe.log.join(" "), /driven off/);
});

test("drought halves farm output, harvest boosts it, storms stop windmills", () => {
  const base = make();
  base.res.food = 100;
  const normal = next(base).res.food;
  const dry = next({ ...base, warning: "drought" }).res.food;
  const bountiful = next({ ...base, warning: "harvest" }).res.food;
  assert.ok(dry < normal && bountiful > normal);
  const windy = make();
  windy.buildings.windmill = 2;
  const calm = next(windy);
  assert.equal(calm.res.energy, windy.res.energy + 12);
  const storm = next({ ...windy, warning: "storm" });
  assert.equal(storm.res.energy, windy.res.energy);
});

test("the smithy converts wood, stone and energy into tools that boost gatherers", () => {
  let s = make({ start: "rich" });
  s = apply(s, { type: "build", id: "smithy" });
  s = apply(s, { type: "assign", job: "lumber", delta: -1 });
  s = apply(s, { type: "assign", job: "smithy", delta: 1 });
  const before = { ...s.res };
  const after = next(s);
  // One tool crafted, then wear of ceil(0.15 * 5 gatherers) = 1.
  assert.equal(after.res.tools, before.tools + 1 - 1);
  // Conservation: stone and energy spent equal tools crafted.
  assert.equal(before.stone - after.res.stone, 1);
  assert.equal(before.energy - after.res.energy, 1);
  const equipped = make();
  equipped.res.tools = 10;
  const bare = make();
  assert.ok(next(equipped).res.food > next(bare).res.food);
});

test("machines slow down without energy", () => {
  let s = make();
  s.res.energy = 0;
  s = apply(s, { type: "build", id: "quarry" });
  s = apply(s, { type: "assign", job: "lumber", delta: -1 });
  s = apply(s, { type: "assign", job: "quarry", delta: 1 });
  const out = next(s);
  assert.equal(out.res.stone, s.res.stone);
  assert.match(out.log.join(" "), /energy/);
});

test("surviving every day completes the run and the score counts people and stockpiles", () => {
  let s = make({ days: 5, start: "rich" });
  for (let i = 0; i < 5; i++) s = next(s);
  assert.equal(s.over.completed, true);
  assert.equal(s.day, 6);
  assert.equal(scoreOf(s), s.pop * 40 + s.res.wood + s.res.stone + s.res.food + s.res.energy + s.res.tools * 3);
  assert.equal(next(s), s); // no further days after the end
});

test("events are deterministic for a seed and only happen when enabled", () => {
  const run = (events, seed) => {
    let s = createColony({ days: 30, events, seed, difficulty: "hard" });
    for (let i = 0; i < 12; i++) s = next(s);
    return s;
  };
  assert.deepEqual(run(true, 3), run(true, 3));
  assert.ok(run(true, 3).log.some((l) => l.startsWith("Warning")) || run(true, 4).log.some((l) => l.startsWith("Warning")) || run(true, 5).log.some((l) => l.startsWith("Warning")));
  const calm = run(false, 3);
  assert.ok(!calm.log.some((l) => l.startsWith("Warning")));
  assert.equal(calm.warning, null);
});

test("state survives a JSON round trip mid-run", () => {
  let s = make({ events: true, difficulty: "hard" });
  for (let i = 0; i < 6; i++) s = next(s);
  const copy = JSON.parse(JSON.stringify(s));
  assert.deepEqual(next(copy), next(s));
});

test("restoreColony rejects garbage and partial saves", () => {
  const good = JSON.parse(JSON.stringify(make()));
  assert.ok(restoreColony(good));
  for (const g of [null, 1, "x", [], {}, { buildings: {} }]) assert.equal(restoreColony(g), null);
  for (const bad of [{ res: null }, { res: { wood: NaN } }, { jobs: undefined }, { active: {} }, { log: undefined }, { difficulty: "x" }, { day: NaN }, { pop: -3 }, { buildings: { farm: "1" } }, { warning: "meteor" }]) {
    assert.equal(restoreColony({ ...good, ...bad }), null, JSON.stringify(bad));
  }
});

test("starvation never leaves more workers assigned than colonists", () => {
  let s = make();
  s.res.food = 0;
  s.pop = 6;
  s.jobs = { farm: 3, lumber: 3, quarry: 0, smithy: 0 };
  s = next(s);
  assert.ok(s.pop < 6);
  assert.ok(Object.values(s.jobs).reduce((a, b) => a + b, 0) <= s.pop);
});
