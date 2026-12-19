// Card Management Simulator: collect cards, build a deck, fight an AI dealer, upgrade/sell between matches.
import { allNum, baseValid, clone, fail, isInt, isList, isNum, isObj, isStr, note, rngFor, weightedPick } from "./common.js";

export const RARITIES = ["common", "rare", "epic", "legendary"];
export const PRICE = { common: 15, rare: 45, epic: 120, legendary: 300 };
export const MAX_LEVEL = 3;
export const DECK_MIN = 5;
export const DECK_MAX = 8;
export const PACKS = {
  basic: { label: "Basic pack", cost: 50, weights: [["common", 70], ["rare", 25], ["epic", 4.5], ["legendary", 0.5]] },
  premium: { label: "Premium pack", cost: 140, weights: [["rare", 65], ["epic", 28], ["legendary", 7]] },
};
const HAND_SIZE = 4;
const MAX_ROUNDS = 8;

// cost = mana, dmg = damage, pierce = ignores shield, shield, heal, mana = mana refunded on play.
export const CARDS = {
  spark: { name: "Spark", rarity: "common", cost: 1, dmg: 3, icon: "✨" },
  bolt: { name: "Bolt", rarity: "common", cost: 2, dmg: 5, icon: "⚡" },
  buckler: { name: "Buckler", rarity: "common", cost: 1, shield: 3, icon: "🛡️" },
  potion: { name: "Potion", rarity: "common", cost: 1, heal: 3, icon: "🧪" },
  tap: { name: "Mana Tap", rarity: "common", cost: 1, mana: 2, icon: "🔷" },
  blade: { name: "Blade", rarity: "rare", cost: 3, dmg: 8, icon: "🗡️" },
  bulwark: { name: "Bulwark", rarity: "rare", cost: 2, shield: 7, icon: "🏰" },
  leech: { name: "Leech", rarity: "rare", cost: 3, dmg: 4, heal: 4, icon: "🦇" },
  lance: { name: "Lance", rarity: "rare", cost: 3, dmg: 6, pierce: true, icon: "🔱" },
  inferno: { name: "Inferno", rarity: "epic", cost: 4, dmg: 11, icon: "🔥" },
  aegis: { name: "Aegis", rarity: "epic", cost: 3, shield: 10, heal: 2, icon: "🔰" },
  siphon: { name: "Siphon", rarity: "epic", cost: 4, dmg: 7, heal: 6, icon: "🌀" },
  surge: { name: "Surge", rarity: "epic", cost: 2, mana: 4, dmg: 2, icon: "💠" },
  dragon: { name: "Dragon", rarity: "legendary", cost: 6, dmg: 16, pierce: true, icon: "🐉" },
  phoenix: { name: "Phoenix", rarity: "legendary", cost: 5, dmg: 8, heal: 8, shield: 4, icon: "🦅" },
  titan: { name: "Titan", rarity: "legendary", cost: 5, shield: 14, dmg: 6, icon: "🗿" },
};
const IDS_BY_RARITY = Object.fromEntries(RARITIES.map((r) => [r, Object.keys(CARDS).filter((id) => CARDS[id].rarity === r)]));
const STARTER = ["spark", "spark", "bolt", "bolt", "buckler", "buckler", "potion", "tap"];
const DIFF_TIER = { easy: -1, normal: 0, hard: 2 };

const scaled = (v, level) => (v ? Math.round(v * (1 + 0.25 * (level - 1))) : 0);
export function cardStats(id, level = 1) {
  const c = CARDS[id];
  return { ...c, id, level, dmg: scaled(c.dmg, level), shield: scaled(c.shield, level), heal: scaled(c.heal, level) };
}
export const upgradeCost = (card) => PRICE[CARDS[card.id].rarity] * card.level;
export function sellValue(card) {
  let spent = PRICE[CARDS[card.id].rarity];
  for (let l = 1; l < card.level; l++) spent += PRICE[CARDS[card.id].rarity] * l;
  return Math.floor(spent / 2);
}
export const collectionValue = (s) => s.collection.reduce((a, c) => a + sellValue(c), 0);
export const manaFor = (round) => Math.min(8, 2 + round);

export function cardScore(s) {
  return Math.max(0, s.wins * 200 + Math.max(0, s.coins - s.startCoins) + Math.floor(collectionValue(s) / 2));
}

export function createGame({ settings = {}, seed = 1 } = {}) {
  const startCoins = Number(settings.startingCoins) || 200;
  const matches = Number(settings.matches) || 10;
  const difficulty = DIFF_TIER[settings.difficulty] !== undefined ? settings.difficulty : "normal";
  const collection = STARTER.map((id, i) => ({ uid: i + 1, id, level: 1 }));
  return {
    v: 1, kind: "card", seed, rolls: 0, nextUid: collection.length + 1, difficulty, startCoins, matches,
    coins: startCoins, wins: 0, losses: 0, draws: 0, played: 0, collection, deck: collection.map((c) => c.uid),
    phase: "shop", battle: null, lastResult: null, over: null, notice: null,
  };
}

const rollRng = (s) => rngFor(s.seed, s.rolls++);
function shuffled(arr, rnd) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function buyPack(state, kind) {
  const pack = PACKS[kind];
  if (!pack) return fail(state, "Unknown pack.");
  if (state.over || state.phase !== "shop") return fail(state, "You can only buy packs between matches.");
  if (state.coins < pack.cost) return fail(state, `Not enough coins (need ${pack.cost}).`);
  const s = clone(state);
  const rnd = rollRng(s);
  s.coins -= pack.cost;
  const got = [];
  for (let i = 0; i < 3; i++) {
    const rarity = weightedPick(rnd, pack.weights);
    const id = rnd.pick(IDS_BY_RARITY[rarity]);
    const card = { uid: s.nextUid++, id, level: 1 };
    s.collection.push(card);
    got.push(CARDS[id].name);
  }
  return note(s, `${pack.label}: ${got.join(", ")}.`);
}

const find = (s, uid) => s.collection.find((c) => c.uid === uid);

export function sellCard(state, uid) {
  if (state.over) return fail(state, "The season is over.");
  if (state.phase !== "shop") return fail(state, "Not during a match.");
  const card = find(state, uid);
  if (!card) return fail(state, "You do not own that card.");
  if (state.collection.length <= DECK_MIN) return fail(state, `Keep at least ${DECK_MIN} cards.`);
  const s = clone(state);
  s.coins += sellValue(card);
  s.collection = s.collection.filter((c) => c.uid !== uid);
  s.deck = s.deck.filter((u) => u !== uid);
  if (s.deck.length < DECK_MIN) {
    for (const c of s.collection) if (s.deck.length < DECK_MIN && !s.deck.includes(c.uid)) s.deck.push(c.uid);
  }
  return note(s, `Sold ${CARDS[card.id].name} for ${sellValue(card)} coins.`);
}

export function upgradeCard(state, uid) {
  if (state.over) return fail(state, "The season is over.");
  if (state.phase !== "shop") return fail(state, "Not during a match.");
  const card = find(state, uid);
  if (!card) return fail(state, "You do not own that card.");
  if (card.level >= MAX_LEVEL) return fail(state, "Already at max level.");
  const cost = upgradeCost(card);
  if (state.coins < cost) return fail(state, `Not enough coins (need ${cost}).`);
  const s = clone(state);
  s.coins -= cost;
  find(s, uid).level += 1;
  return note(s, `${CARDS[card.id].name} is now level ${card.level + 1}.`);
}

export function toggleDeck(state, uid) {
  if (state.over) return fail(state, "The season is over.");
  if (state.phase !== "shop") return fail(state, "Not during a match.");
  if (!find(state, uid)) return fail(state, "You do not own that card.");
  const s = clone(state);
  if (s.deck.includes(uid)) {
    if (s.deck.length <= DECK_MIN) return fail(state, `A deck needs at least ${DECK_MIN} cards.`);
    s.deck = s.deck.filter((u) => u !== uid);
  } else {
    if (s.deck.length >= DECK_MAX) return fail(state, `A deck holds at most ${DECK_MAX} cards.`);
    s.deck.push(uid);
  }
  return { ...s, notice: null };
}

function opponentTier(s) {
  return Math.max(0, s.played + DIFF_TIER[s.difficulty]);
}
function buildDealerDeck(tier, rnd) {
  const weights = [["common", Math.max(10, 80 - 9 * tier)], ["rare", 15 + 2 * tier], ["epic", 1 + 2 * tier], ["legendary", Math.max(0, tier - 4)]];
  const level = 1 + (tier >= 7 ? 1 : 0) + (tier >= 12 ? 1 : 0);
  return Array.from({ length: 8 }, () => ({ id: rnd.pick(IDS_BY_RARITY[weightedPick(rnd, weights.filter(([, w]) => w > 0))]), level }));
}

export function startBattle(state) {
  if (state.over) return fail(state, "The season is over.");
  if (state.phase !== "shop") return fail(state, "A match is already running.");
  if (state.deck.length < DECK_MIN) return fail(state, `Build a deck of at least ${DECK_MIN} cards.`);
  const s = clone(state);
  const tier = opponentTier(s);
  const rnd = rollRng(s);
  const dealerDeck = buildDealerDeck(tier, rnd);
  const ehp = 14 + Math.round(1.5 * tier) + (s.difficulty === "hard" ? 3 : 0);
  s.battle = {
    tier, round: 1, php: 20, ehp, maxEhp: ehp, pshield: 0, eshield: 0, mana: manaFor(1), dealerDeck,
    hand: shuffled(s.deck, rnd).slice(0, HAND_SIZE), log: [`Match ${s.played + 1} vs Dealer (tier ${tier}).`],
  };
  s.phase = "battle";
  return { ...s, notice: null };
}

function side(b, who) {
  const k = who === "p" ? ["php", "pshield", 20] : ["ehp", "eshield", b.maxEhp];
  return {
    get hp() { return b[k[0]]; }, set hp(v) { b[k[0]] = v; },
    get shield() { return b[k[1]]; }, set shield(v) { b[k[1]] = v; },
    max: k[2],
  };
}
// Applies damage/shield/heal; returns the mana the card refunds.
function applyEffect(card, self, foe, who, log) {
  const c = cardStats(card.id, card.level);
  if (c.dmg) {
    const absorbed = c.pierce ? 0 : Math.min(foe.shield, c.dmg);
    foe.shield -= absorbed;
    foe.hp -= c.dmg - absorbed;
  }
  if (c.shield) self.shield += c.shield;
  if (c.heal) self.hp = Math.min(self.max, self.hp + c.heal);
  log.push(`${who} played ${c.name}.`);
  return c.mana ?? 0;
}

export function playCard(state, uid) {
  if (state.phase !== "battle") return fail(state, "No match is running.");
  const b = state.battle;
  if (!b.hand.includes(uid)) return fail(state, "That card is not in your hand.");
  const card = find(state, uid);
  const c = cardStats(card.id, card.level);
  if (c.cost > b.mana) return fail(state, `Not enough mana (${c.cost} needed).`);
  const s = clone(state);
  const bt = s.battle;
  bt.mana += applyEffect(card, side(bt, "p"), side(bt, "e"), "You", bt.log) - c.cost;
  bt.hand = bt.hand.filter((u) => u !== uid);
  if (bt.ehp <= 0) return settle(s, "win");
  return { ...s, notice: null };
}

function dealerValue(c, ehp, maxEhp) {
  const heal = c.heal ? (ehp < maxEhp * 0.6 ? 1.2 : 0.3) : 0;
  return (c.dmg * (c.pierce ? 1.2 : 1) + c.shield * 0.7 + c.heal * heal + (c.mana ? c.mana * 0.8 : 0)) / Math.max(1, c.cost - (c.mana ?? 0) * 0.3);
}

export function endTurn(state) {
  if (state.phase !== "battle") return fail(state, "No match is running.");
  const s = clone(state);
  const b = s.battle;
  const rnd = rollRng(s);
  // Dealer turn: draw 4 cards and play the best value-per-mana cards it can afford.
  b.eshield = 0;
  let mana = manaFor(b.round);
  const hand = shuffled(b.dealerDeck, rnd).slice(0, HAND_SIZE).map((c) => cardStats(c.id, c.level));
  hand.sort((x, y) => dealerValue(y, b.ehp, b.maxEhp) - dealerValue(x, b.ehp, b.maxEhp));
  for (const c of hand) {
    if (c.cost > mana) continue;
    mana += applyEffect(c, side(b, "e"), side(b, "p"), "Dealer", b.log) - c.cost;
    if (b.php <= 0) return settle(s, "loss");
  }
  if (b.round >= MAX_ROUNDS) return settle(s, b.php > b.ehp ? "win" : b.php === b.ehp ? "draw" : "loss");
  b.round += 1;
  b.pshield = 0;
  b.mana = manaFor(b.round);
  b.hand = shuffled(s.deck, rnd).slice(0, HAND_SIZE);
  return { ...s, notice: null };
}

function settle(s, outcome) {
  const idx = s.played;
  const reward = outcome === "win" ? 60 + 12 * idx : outcome === "draw" ? 35 : 20;
  s.coins += reward;
  s.played += 1;
  if (outcome === "win") s.wins += 1;
  else if (outcome === "draw") s.draws += 1;
  else s.losses += 1;
  s.lastResult = { outcome, reward, php: Math.max(0, s.battle.php), ehp: Math.max(0, s.battle.ehp), log: s.battle.log.slice(-12) };
  s.battle = null;
  s.phase = "result";
  return { ...s, notice: null };
}

export function nextMatch(state) {
  if (state.phase !== "result") return fail(state, "Nothing to continue.");
  const s = clone(state);
  s.phase = "shop";
  s.lastResult = null;
  if (s.played >= s.matches) {
    const target = Math.ceil(s.matches * 0.5);
    s.over = { completed: s.wins >= target, summary: `${s.wins} wins in ${s.matches} matches (goal ${target}), ${s.coins} coins.` };
  }
  return { ...s, notice: null };
}


const COINS = [100, 200, 300];
const MATCHES = [8, 10, 12];
const cardOk = (c, uid) => isObj(c) && Object.hasOwn(CARDS, c.id) && isInt(c.level, 1, MAX_LEVEL) && (!uid || isInt(c.uid, 1));

// Saved snapshots may be any JSON from the server: accept only a well-formed, still-running card run.
export function validate(s) {
  if (!baseValid(s, "card") || !(s.difficulty in DIFF_TIER)) return false;
  if (!COINS.includes(s.startCoins) || !MATCHES.includes(s.matches) || !isNum(s.coins) || s.coins < 0) return false;
  if (!isInt(s.rolls) || !isInt(s.nextUid, 1) || !["wins", "losses", "draws"].every((k) => isInt(s[k]))) return false;
  if (!isInt(s.played, 0, s.matches) || s.played !== s.wins + s.losses + s.draws) return false;
  if (!isList(s.collection, 1000) || !s.collection.every((c) => cardOk(c, true))) return false;
  const uids = new Set(s.collection.map((c) => c.uid));
  if (uids.size !== s.collection.length || s.collection.length < DECK_MIN || s.collection.some((c) => c.uid >= s.nextUid)) return false;
  if (!isList(s.deck, DECK_MAX) || s.deck.length < DECK_MIN || new Set(s.deck).size !== s.deck.length || !s.deck.every((u) => uids.has(u))) return false;
  if (s.phase === "battle") {
    const b = s.battle;
    if (!allNum(b, ["php", "ehp", "maxEhp", "pshield", "eshield", "mana"]) || !isInt(b.tier) || !isInt(b.round, 1, MAX_ROUNDS)) return false;
    if (!isList(b.dealerDeck, 8) || b.dealerDeck.length === 0 || !b.dealerDeck.every((c) => cardOk(c, false))) return false;
    if (!isList(b.hand, HAND_SIZE) || !b.hand.every((u) => uids.has(u)) || !isList(b.log, 200) || !b.log.every(isStr)) return false;
    return s.lastResult === null;
  }
  if (s.battle !== null) return false;
  if (s.phase === "result") {
    const r = s.lastResult;
    return allNum(r, ["reward", "php", "ehp"]) && ["win", "draw", "loss"].includes(r.outcome) && isList(r.log, 50) && r.log.every(isStr);
  }
  return s.phase === "shop" && s.lastResult === null;
}
