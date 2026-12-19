import assert from "node:assert/strict";
import { test } from "node:test";
import { createRandom } from "../../platform/random.js";
import construction, { cellFromPoint, create as createGame, pieceAtPanel } from "./constructionSimulator.js";
import {
  advance, analyse, cellAt, COLS, contractFor, createProject, finishContract, inspect, LEVELS, PIECES, placeAt, qualityOf, restore, serialize, step, WARN_SECONDS,
} from "./constructionLogic.js";

const empty = () => ".".repeat(COLS * LEVELS);
const put = (cells, list) => {
  const a = Array.from(cells);
  for (const [piece, x, l] of list) a[l * COLS + x] = piece;
  return a.join("");
};
const ready = (opts = {}) => {
  const s = createProject(opts);
  s.pause = 0;
  s.mats = 999;
  return s;
};
const build = (s, list) => {
  for (const [piece, x, l] of list) {
    s.craneCd = 0;
    const r = placeAt(s, piece, x, l);
    assert.ok(r.ok, `${piece}@${x},${l}: ${r.reason}`);
  }
};
const shed = [["F", 2, 0], ["F", 5, 0], ["C", 2, 1], ["C", 5, 1], ["S", 2, 2], ["S", 3, 2], ["S", 4, 2], ["S", 5, 2]];

test("placement rules: foundations only on ground, others need a foundation row, one piece per cell", () => {
  const s = ready();
  assert.equal(placeAt(s, "F", 3, 2).reason, "Foundations go on the ground");
  assert.equal(placeAt(s, "C", 3, 0).reason, "Pour a foundation first");
  assert.equal(placeAt(s, "F", 3, 0).ok, true);
  assert.equal(placeAt(s, "C", 3, 1).reason, "Crane is busy");
  s.craneCd = 0;
  assert.equal(placeAt(s, "F", 3, 0).reason, "Space taken");
  assert.equal(placeAt(s, "C", -1, 1).ok, false);
});

test("budget, material deliveries and crane reach limit what can be built", () => {
  const s = ready();
  s.money = 10;
  assert.equal(placeAt(s, "F", 1, 0).reason, "Over budget");
  s.money = 100;
  s.mats = 1;
  assert.equal(placeAt(s, "F", 1, 0).reason, "Waiting for material delivery");
  s.mats = 50;
  assert.equal(placeAt(s, "F", 1, 0).ok, true);
  assert.equal(s.money, 80);
  assert.equal(s.mats, 48);
  s.craneCd = 0;
  assert.equal(placeAt(s, "C", 1, 13).reason, "Beyond crane reach");
  // Deliveries refill the yard up to its cap.
  s.mats = 0;
  for (let i = 0; i < 60 * 13; i++) step(s, 1 / 60);
  assert.equal(s.mats, 24);
  for (let i = 0; i < 60 * 120; i++) { s.timeLeft = 999; step(s, 1 / 60); }
  assert.equal(s.mats, 60);
});

test("a supported column-and-slab shed is stable; slabs must hang off real supports", () => {
  const a = analyse(Array.from(put(empty(), shed)));
  assert.deepEqual(a.unstable, []);
  assert.equal(a.height, 2);
  assert.equal(a.area, 4);
  // Floating beam and a column on nothing are both unsupported.
  const floating = analyse(Array.from(put(empty(), [["B", 4, 5], ["C", 8, 3]])));
  assert.equal(floating.unstable.length, 2);
  // Span too long: supports four cells apart carry a floor, six apart do not carry a middle slab.
  const wide = analyse(Array.from(put(empty(), [["F", 2, 0], ["F", 9, 0], ["C", 2, 1], ["C", 9, 1], ...[2, 3, 4, 5, 6, 7, 8, 9].map((x) => ["S", x, 2])])));
  assert.ok(wide.unstable.length >= 3);
  // Overhang beyond one cell collapses, one cell is fine.
  const overhang1 = analyse(Array.from(put(empty(), [...shed, ["S", 6, 2]])));
  assert.deepEqual(overhang1.unstable, []);
  const overhang2 = analyse(Array.from(put(empty(), [...shed, ["S", 6, 2], ["S", 7, 2]])));
  assert.deepEqual(overhang2.unstable, [2 * COLS + 7]);
});

test("loads accumulate down a column and overloading is detected", () => {
  const tall = [["F", 2, 0]];
  for (let l = 1; l <= 3; l++) tall.push(["C", 2, l]);
  const a = analyse(Array.from(put(empty(), tall)));
  assert.equal(a.load[1 * COLS + 2], 3); // three stacked columns
  assert.equal(a.load[0 * COLS + 2], 4);
  // Eight floors on two columns put more weight on the base than a column can carry.
  const heavy = [["F", 2, 0], ["F", 5, 0]];
  for (let l = 1; l <= 17; l++) {
    if (l % 2 === 0) for (let x = 2; x <= 5; x++) heavy.push(["S", x, l]);
    else for (const x of [2, 5]) heavy.push(["C", x, l]);
  }
  const over = analyse(Array.from(put(empty(), heavy)));
  assert.ok(over.maxUtil > 1, `util ${over.maxUtil}`);
  assert.ok(over.unstable.includes(1 * COLS + 2));
  assert.ok(qualityOf(0.2) === 1 && qualityOf(1) === 0);
});

test("unsupported pieces collapse after the warning time and take what they carried", () => {
  const s = ready();
  build(s, shed);
  step(s, 0.1);
  assert.equal(s.collapsed, 0);
  // Remove the left column: slab loses one support but still hangs off the right (overhang > 1) -> collapses.
  placeAt(s, "X", 2, 1);
  for (let i = 0; i < Math.ceil((WARN_SECONDS + 0.2) * 60); i++) step(s, 1 / 60);
  assert.ok(s.collapsed >= 2);
  assert.equal(cellAt(s, 3, 2), ".");
  assert.equal(cellAt(s, 5, 1), "C");
});

test("adding the missing support within the warning window saves the structure", () => {
  const s = ready();
  build(s, shed);
  placeAt(s, "X", 2, 1);
  for (let i = 0; i < 30; i++) step(s, 1 / 60);
  s.craneCd = 0;
  assert.equal(placeAt(s, "C", 2, 1).ok, true);
  for (let i = 0; i < 300; i++) step(s, 1 / 60);
  assert.equal(s.collapsed, 0);
  assert.equal(cellAt(s, 3, 2), "S");
});

test("inspection checks requirements; a delivered contract scores quality, time and budget", () => {
  const s = ready();
  assert.match(inspect(s).reason, /Needs height/);
  build(s, shed);
  step(s, 0.01);
  const r = inspect(s);
  assert.equal(r.ok, true, r.reason);
  const c = contractFor(s);
  assert.ok(r.points > c.base * 0.5 && r.points < c.base + 400);
  assert.equal(s.points, r.points);
  assert.ok(s.money < c.budget);
  assert.equal(advance(s), null);
  assert.equal(s.index, 1);
});

test("missing the deadline fails the contract; two failures end the run, clean sweep completes it", () => {
  const s = ready({ contracts: 2 });
  s.timeLeft = 0.01;
  assert.deepEqual(step(s, 0.05), ["timeout"]);
  assert.equal(s.failures, 1);
  assert.equal(advance(s), null);
  assert.equal(s.index, 1);
  s.pause = 0;
  s.timeLeft = 0.01;
  step(s, 0.05);
  assert.equal(advance(s).completed, false);

  const win = ready({ contracts: 1 });
  build(win, shed);
  step(win, 0.01);
  assert.equal(inspect(win).ok, true);
  const out = advance(win);
  assert.equal(out.completed, true);
});

test("difficulty scales budgets and deadlines, crane type scales reach", () => {
  const easy = contractFor(createProject({ difficulty: "easy" }), 0);
  const hard = contractFor(createProject({ difficulty: "hard" }), 0);
  assert.ok(easy.budget > hard.budget && easy.time > hard.time);
  const heavy = ready({ crane: "heavy" });
  assert.equal(placeAt(heavy, "F", 1, 0).ok, true);
  const std = ready({ crane: "standard" });
  std.craneCd = 0;
  assert.equal(placeAt(std, "C", 1, 13).ok, false);
  heavy.craneCd = 0;
  assert.notEqual(placeAt(heavy, "C", 1, 13).reason, "Beyond crane reach");
});

test("every contract is achievable within its budget with a sensible design", () => {
  // Floors of width 7 on three supports, one floor every second level, columns in between.
  const design = (c) => {
    const list = [];
    const supports = [2, 5, 8];
    for (const x of supports) list.push(["F", x, 0]);
    const floors = Math.ceil(c.area / 7);
    const top = Math.max(c.height, floors * 2);
    for (let l = 1; l <= top; l++) {
      const isFloor = l % 2 === 0 && l / 2 <= floors;
      for (const x of supports) if (!isFloor) list.push(["C", x, l]);
      if (isFloor) for (let x = 2; x <= 8; x++) list.push(["S", x, l]);
    }
    return list;
  };
  for (let i = 0; i < 5; i++) {
    const s = ready({ contracts: 5, difficulty: "hard", crane: "heavy" });
    s.index = i;
    const c = contractFor(s);
    s.money = c.budget;
    s.timeLeft = c.time;
    build(s, design(c));
    step(s, 0.01);
    const r = inspect(s);
    assert.ok(r.ok, `${c.name}: ${r.reason}; money ${s.money}`);
    assert.ok(s.money >= 0);
  }
});

test("snapshots round trip and the canvas game maps clicks to cells", () => {
  const s = ready();
  build(s, shed.slice(0, 3));
  const copy = restore(JSON.parse(JSON.stringify(serialize(s))));
  assert.equal(copy.cells, s.cells);
  assert.equal(copy.money, s.money);
  assert.deepEqual(cellFromPoint(5, 430), { x: 0, level: 0 });
  assert.equal(cellFromPoint(700, 100), null);
  assert.equal(pieceAtPanel(700, 50 + 5), "F");

  const g = createGame({ settings: { contracts: 1 }, random: createRandom(1) });
  g.project.mats = 99;
  const idle = { pointer: { x: 0, y: 0, down: false, clicked: false, inside: false }, pressed: {}, down: {} };
  for (let i = 0; i < 200; i++) g.update(1 / 60, idle);
  const click = (x, y) => ({ pointer: { x, y, down: true, clicked: true, inside: true }, pressed: {}, down: {} });
  g.update(1 / 60, click(700, 55)); // select foundation
  g.update(1 / 60, click(2 * 24 + 5, 420));
  assert.equal(cellAt(g.project, 2, 0), "F");
  const again = createGame({ saved: JSON.parse(JSON.stringify(g.snapshot())), settings: {}, random: createRandom(1) });
  assert.equal(cellAt(again.project, 2, 0), "F");
  assert.equal(again.ui.piece, "F");
  assert.equal(construction.height, 480);
  assert.equal(PIECES.S.mats, 2);
});

const garbage = [null, 7, "x", [], {}, { cells: "FFF" }, { cells: 5, crane: {} }];
test("restore rejects garbage and partial saves, and a restored finished contract still advances", () => {
  for (const g of garbage) assert.equal(restore(g), null);
  const good = JSON.parse(JSON.stringify(serialize(createProject({}))));
  assert.ok(restore(good));
  for (const bad of [{ cells: "z".repeat(COLS * LEVELS) }, { crane: "nope" }, { difficulty: "__proto__" }, { index: 9 }, { count: 99 }, { money: NaN }, { timeLeft: "5" }, { warn: 3 }]) {
    assert.equal(restore({ ...good, ...bad }), null, JSON.stringify(bad));
  }
  assert.deepEqual(restore({ ...good, warn: undefined }).warn, {});
  for (const g of garbage) assert.doesNotThrow(() => createGame({ saved: { project: g, tool: {} }, settings: {}, random: createRandom(1) }));
});

test("a run restored in the done state advances after the pause timer", () => {
  const s = createProject({ contracts: 2 });
  s.pause = 0;
  finishContract(s, true);
  const g = createGame({ saved: JSON.parse(JSON.stringify({ project: serialize(s), tool: "F" })), settings: {}, random: createRandom(1) });
  const idle = { pointer: { x: 0, y: 0, down: false, clicked: false, inside: false }, pressed: {}, down: {} };
  for (let i = 0; i < 200; i++) g.update(1 / 60, idle);
  assert.equal(g.project.index, 1);
  assert.equal(g.project.done, false);
});

test("a touch tap builds even when pointer.inside is false", () => {
  const g = createGame({ settings: { contracts: 1 }, random: createRandom(1) });
  g.project.mats = 99;
  const idle = { pointer: { x: 0, y: 0, down: false, clicked: false, inside: false }, pressed: {}, down: {} };
  for (let i = 0; i < 200; i++) g.update(1 / 60, idle);
  const tap = (x, y) => ({ pointer: { x, y, down: true, clicked: true, inside: false }, pressed: {}, down: {} });
  g.update(1 / 60, tap(700, 55));
  g.update(1 / 60, tap(2 * 24 + 5, 420));
  assert.equal(cellAt(g.project, 2, 0), "F");
});
