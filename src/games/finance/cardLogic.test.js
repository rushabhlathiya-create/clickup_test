import assert from "node:assert/strict";
import { test } from "node:test";
import { buyPack, cardScore, createGame, endTurn, nextMatch, playCard, sellCard, startBattle, toggleDeck, upgradeCard, PACKS } from "./cardLogic.js";

const make = (settings = {}, seed = 7) => createGame({ settings, seed });

test("buying a pack spends coins and adds three cards", () => {
  const s = buyPack(make(), "basic");
  assert.equal(s.coins, 200 - PACKS.basic.cost);
  assert.equal(s.collection.length, 11);
});

test("cannot buy a pack without enough coins", () => {
  const s = make({ startingCoins: 100 });
  const r = buyPack(buyPack(s, "basic"), "premium");
  assert.equal(r.notice.type, "error");
  assert.equal(r.coins, 50);
});

test("pack results are deterministic for the same seed", () => {
  assert.deepEqual(buyPack(make({}, 3), "premium").collection, buyPack(make({}, 3), "premium").collection);
  assert.notDeepEqual(buyPack(make({}, 3), "premium").collection, buyPack(make({}, 4), "premium").collection);
});

test("upgrade costs coins, raises level and is validated", () => {
  let s = make();
  const uid = s.collection[0].uid;
  s = upgradeCard(s, uid);
  assert.equal(s.collection[0].level, 2);
  assert.equal(s.coins, 200 - 15);
  const poor = make({ startingCoins: 100 });
  poor.coins = 5;
  assert.equal(upgradeCard(poor, uid).notice.type, "error");
});

test("selling pays half value, removes from deck, keeps minimum collection", () => {
  let s = buyPack(make(), "basic");
  const uid = s.collection[0].uid;
  const coins = s.coins;
  s = sellCard(s, uid);
  assert.equal(s.coins, coins + 7);
  assert.ok(!s.deck.includes(uid));
  let tiny = make();
  tiny.collection = tiny.collection.slice(0, 5);
  assert.equal(sellCard(tiny, tiny.collection[0].uid).notice.type, "error");
});

test("deck size is bounded", () => {
  let s = buyPack(make(), "basic");
  const extra = s.collection[8].uid;
  assert.equal(toggleDeck(s, extra).notice.type, "error");
  const small = { ...s, deck: s.deck.slice(0, 5) };
  assert.equal(toggleDeck(small, small.deck[0]).notice.type, "error");
});

test("mana limits what can be played in a battle", () => {
  let s = startBattle(make());
  assert.equal(s.phase, "battle");
  s.battle.mana = 0;
  const uid = s.battle.hand.find((u) => s.collection.find((c) => c.uid === u).id !== "x");
  const r = playCard(s, uid);
  assert.equal(r.notice.type, "error");
});

test("playing damage cards reduces dealer hp and a match always ends", () => {
  let s = startBattle(make());
  const before = s.battle.ehp;
  const uid = s.battle.hand.find((u) => ["spark", "bolt"].includes(s.collection.find((c) => c.uid === u).id));
  if (uid) assert.ok(playCard(s, uid).battle.ehp < before);
  let guard = 0;
  while (s.phase === "battle" && guard++ < 20) s = endTurn(s);
  assert.equal(s.phase, "result");
  assert.equal(s.played, 1);
  assert.ok(s.coins > 200);
});

test("season ends after the configured matches with a summary", () => {
  let s = make({ matches: 8 });
  for (let i = 0; i < 8; i++) {
    s = startBattle(s);
    while (s.phase === "battle") s = endTurn(s);
    s = nextMatch(s);
  }
  assert.ok(s.over);
  assert.equal(typeof s.over.completed, "boolean");
  assert.ok(startBattle(s).notice.type === "error");
});

test("score rewards wins and snapshot round-trips", () => {
  const s = make();
  const winner = { ...s, wins: 3 };
  assert.ok(cardScore(winner) >= cardScore(s) + 600);
  const restored = JSON.parse(JSON.stringify(startBattle(s)));
  assert.deepEqual(endTurn(restored), endTurn(startBattle(s)));
});

test("sell, upgrade and deck changes are rejected once the season is over", async () => {
  const { sellCard, upgradeCard, toggleDeck, createGame } = await import("./cardLogic.js");
  const s = { ...createGame({ seed: 2 }), over: { completed: false, summary: "x" }, coins: 1000 };
  for (const r of [sellCard(s, 1), upgradeCard(s, 1), toggleDeck(s, 1)]) assert.equal(r.notice.type, "error");
});

test("saved snapshots are validated", async () => {
  const { createGame, validate } = await import("./cardLogic.js");
  const { isSaved } = await import("./common.js");
  const s = createGame({ seed: 4 });
  assert.equal(isSaved(JSON.parse(JSON.stringify(s)), "card", validate), true);
  for (const bad of [{ v: 1, kind: "card" }, { ...s, deck: [999, 1, 2, 3, 4] }, { ...s, collection: [{ uid: 1, id: "nope", level: 1 }] }, { ...s, phase: "battle" }, { ...s, matches: 3 }, { ...s, coins: "1" }, { ...s, phase: "result" }]) {
    assert.equal(isSaved(bad, "card", validate), false);
  }
});
