import { createRandom } from "../../platform/random.js";

// Resource Management Game: a small colony survives N days. Pure, turn-based rules; every action returns a new state.
export const RESOURCES = ["wood", "stone", "food", "energy", "tools"];
export const JOBS = {
  farm: { label: "Farmers", building: "farm", slots: 3 },
  lumber: { label: "Woodcutters", building: "lumber", slots: 3 },
  quarry: { label: "Quarry workers", building: "quarry", slots: 3 },
  smithy: { label: "Smiths", building: "smithy", slots: 2 },
};
export const BUILDINGS = {
  house: { label: "House", cost: { wood: 12, stone: 4 }, note: "+4 colonists of room" },
  farm: { label: "Farm", cost: { wood: 10 }, note: "3 farmers, 3 food each per day" },
  lumber: { label: "Lumber camp", cost: { wood: 6 }, note: "3 woodcutters, 5 wood each" },
  quarry: { label: "Quarry", cost: { wood: 12 }, note: "3 workers, 3 stone each, 1 energy each" },
  smithy: { label: "Smithy", cost: { wood: 15, stone: 10 }, note: "2 smiths turn 2 wood + 1 stone + 1 energy into a tool" },
  windmill: { label: "Windmill", cost: { wood: 12, stone: 8 }, note: "+6 energy per day (none in storms)" },
  tower: { label: "Watchtower", cost: { wood: 10, stone: 15 }, note: "Defence 2 against raids" },
};
export const BASE_HOUSING = 6;
export const HOUSE_ROOM = 4;
export const STARVE_LIMIT = 3;

export const STARTS = {
  lean: { wood: 25, stone: 8, food: 30, energy: 0, tools: 0 },
  standard: { wood: 40, stone: 15, food: 45, energy: 5, tools: 0 },
  rich: { wood: 80, stone: 35, food: 80, energy: 15, tools: 4 },
};
// eventChance: per day (after day 2); raidBonus: extra raider strength.
export const DIFFICULTY = { easy: { eventChance: 0.2, raidBonus: 0 }, normal: { eventChance: 0.3, raidBonus: 0 }, hard: { eventChance: 0.4, raidBonus: 1 } };
const EVENT_TEXT = {
  drought: "Drought: farms yield half for three days.",
  raid: "Raiders are approaching!",
  storm: "Storm: windmills produce nothing tomorrow.",
  harvest: "Bountiful season: farms yield 50% more for two days.",
  blight: "Blight: a quarter of your food spoils.",
};

export function createColony({ days = 30, difficulty = "normal", start = "standard", events = true, seed = Date.now() >>> 0 } = {}) {
  const res = { ...(STARTS[start] ?? STARTS.standard) };
  return {
    days: Math.max(5, Math.round(days)),
    difficulty: DIFFICULTY[difficulty] ? difficulty : "normal",
    events: events !== false,
    seed: seed >>> 0,
    day: 1,
    res,
    pop: 6,
    buildings: { house: 0, farm: 1, lumber: 1, quarry: 0, smithy: 0, windmill: 0, tower: 0 },
    jobs: { farm: 3, lumber: 3, quarry: 0, smithy: 0 },
    starve: 0,
    active: [], // [{ type, left }]
    warning: null, // event type that strikes on the next day
    log: ["Day 1. Assign workers, build, then end the day."],
    over: null,
  };
}

const isNum = (n, lo = 0, hi = 1e9) => typeof n === "number" && Number.isFinite(n) && n >= lo && n <= hi;
const isObj = (o) => !!o && typeof o === "object" && !Array.isArray(o);

// Validates untrusted saved data; returns the colony or null when it cannot be trusted.
export function restoreColony(saved) {
  if (!isObj(saved)) return null;
  if (!isNum(saved.days, 5, 1000) || !isNum(saved.day, 1, saved.days + 1) || !isNum(saved.pop, 0, 1e6) || !isNum(saved.starve, 0, 1e4) || !isNum(saved.seed, 0, 2 ** 32)) return null;
  if (typeof saved.difficulty !== "string" || !Object.hasOwn(DIFFICULTY, saved.difficulty)) return null;
  if (!isObj(saved.res) || !RESOURCES.every((r) => isNum(saved.res[r]))) return null;
  if (!isObj(saved.buildings) || !Object.keys(BUILDINGS).every((b) => isNum(saved.buildings[b], 0, 1000))) return null;
  if (!isObj(saved.jobs) || !Object.keys(JOBS).every((j) => isNum(saved.jobs[j], 0, 1e6))) return null;
  if (!Array.isArray(saved.active) || !saved.active.every((e) => isObj(e) && typeof e.type === "string" && isNum(e.left, 0, 100))) return null;
  if (!Array.isArray(saved.log) || !saved.log.every((l) => typeof l === "string")) return null;
  if (saved.warning != null && !Object.hasOwn(EVENT_TEXT, saved.warning)) return null;
  if (saved.over != null && (!isObj(saved.over) || typeof saved.over.summary !== "string")) return null;
  return clone({ ...saved, events: saved.events !== false, warning: saved.warning ?? null, over: saved.over ?? null });
}

const clone = (s) => JSON.parse(JSON.stringify(s));
export const housing = (s) => BASE_HOUSING + s.buildings.house * HOUSE_ROOM;
export const slotsFor = (s, job) => s.buildings[JOBS[job].building] * JOBS[job].slots;
export const assigned = (s) => Object.values(s.jobs).reduce((a, b) => a + b, 0);
export const FOOD_PER_PERSON = 1.75;
export const foodNeed = (s) => Math.ceil(s.pop * FOOD_PER_PERSON);
export const idleWorkers = (s) => s.pop - assigned(s);
const activeLeft = (s, type) => s.active.find((e) => e.type === type)?.left ?? 0;
export const isActive = (s, type) => activeLeft(s, type) > 0;
export const canAfford = (s, id) => Object.entries(BUILDINGS[id].cost).every(([r, n]) => s.res[r] >= n);
export const raidStrength = (s) => 1 + Math.floor(s.day / 6) + DIFFICULTY[s.difficulty].raidBonus;
export const defenceOf = (s) => s.buildings.tower * 2;

export function scoreOf(s) {
  const r = s.res;
  return s.pop * 40 + r.wood + r.stone + r.food + r.energy + r.tools * 3;
}

export function apply(state, action) {
  if (state.over) return state;
  const s = clone(state);
  const say = (msg) => { s.log = [msg, ...s.log].slice(0, 10); };
  const refuse = (msg) => ({ ...clone(state), log: [msg, ...state.log].slice(0, 10), rejected: true });
  switch (action.type) {
    case "build": {
      const b = BUILDINGS[action.id];
      if (!b) return state;
      if (!canAfford(s, action.id)) return refuse(`Not enough materials for a ${b.label.toLowerCase()}.`);
      for (const [r, n] of Object.entries(b.cost)) s.res[r] -= n;
      s.buildings[action.id]++;
      say(`Built a ${b.label.toLowerCase()}.`);
      return s;
    }
    case "assign": {
      const job = JOBS[action.job];
      if (!job) return state;
      const delta = action.delta > 0 ? 1 : -1;
      if (delta > 0) {
        if (idleWorkers(s) < 1) return refuse("No idle colonists left.");
        if (s.jobs[action.job] >= slotsFor(s, action.job)) return refuse(`All ${job.label.toLowerCase()} posts are filled - build more.`);
      } else if (s.jobs[action.job] < 1) return state;
      s.jobs[action.job] += delta;
      return s;
    }
    case "next":
      return resolveDay(s);
    default:
      return state;
  }
}

// Returns the changes one more day would bring with the current set-up (no new events rolled).
export function projection(s) {
  const before = { ...s.res }, pop = s.pop;
  const after = resolveDay(clone(s), { roll: false });
  const delta = {};
  for (const r of RESOURCES) delta[r] = after.res[r] - before[r];
  return { delta, pop: after.pop - pop, food: after.res.food };
}

function resolveDay(s, { roll = true } = {}) {
  const notes = [];
  const rnd = createRandom((s.seed + s.day * 131) >>> 0);
  const say = (m) => notes.push(m);

  // Events announced yesterday strike today.
  if (s.warning) {
    const type = s.warning;
    s.warning = null;
    if (type === "raid") {
      const strength = raidStrength(s), defence = defenceOf(s);
      if (defence >= strength) say(`Raiders (strength ${strength}) were driven off by your watchtowers.`);
      else {
        const loot = 0.35 * (1 - Math.min(1, defence / strength) * 0.7);
        const lostFood = Math.floor(s.res.food * loot), lostWood = Math.floor(s.res.wood * loot);
        s.res.food -= lostFood;
        s.res.wood -= lostWood;
        if (defence === 0 && s.pop > 4) s.pop--;
        say(`Raid! Lost ${lostFood} food and ${lostWood} wood${defence === 0 && s.pop >= 4 ? " and a colonist" : ""}.`);
      }
    } else if (type === "blight") {
      const lost = Math.floor(s.res.food * 0.25);
      s.res.food -= lost;
      say(`Blight spoiled ${lost} food.`);
    } else s.active.push({ type, left: type === "drought" ? 3 : type === "harvest" ? 2 : 1 });
  }

  // Workers actually available.
  let free = s.pop;
  const crew = {};
  for (const job of Object.keys(JOBS)) {
    crew[job] = Math.max(0, Math.min(s.jobs[job], slotsFor(s, job), free));
    free -= crew[job];
  }
  s.jobs = { ...crew };

  // Energy first: windmills make it, quarries and smithies burn it.
  const storm = isActive(s, "storm");
  s.res.energy += storm ? 0 : s.buildings.windmill * 6;
  const energyNeed = crew.quarry + crew.smithy;
  const efficiency = energyNeed === 0 ? 1 : Math.min(1, s.res.energy / energyNeed);
  s.res.energy -= Math.min(s.res.energy, energyNeed);
  if (efficiency < 1) say("Not enough energy: machines ran slowly.");

  const gatherers = crew.farm + crew.lumber + crew.quarry;
  const toolBoost = 1 + 0.5 * Math.min(1, s.res.tools / Math.max(1, gatherers));
  const farmMult = (isActive(s, "drought") ? 0.5 : 1) * (isActive(s, "harvest") ? 1.5 : 1);
  s.res.food += Math.floor(crew.farm * 3 * toolBoost * farmMult);
  s.res.wood += Math.floor(crew.lumber * 5 * toolBoost);
  s.res.stone += Math.floor(crew.quarry * 3 * toolBoost * efficiency);
  const crafts = Math.max(0, Math.min(Math.floor(crew.smithy * efficiency), Math.floor(s.res.wood / 2), s.res.stone));
  s.res.wood -= crafts * 2;
  s.res.stone -= crafts;
  s.res.tools += crafts;
  if (s.res.tools > 0) s.res.tools = Math.max(0, s.res.tools - Math.ceil(gatherers * 0.15));

  // Eating.
  const need = foodNeed(s);
  if (s.res.food >= need) {
    s.res.food -= need;
    s.starve = 0;
  } else {
    const deficit = need - s.res.food;
    s.res.food = 0;
    const lost = Math.min(s.pop, Math.ceil(deficit / 2));
    s.pop -= lost;
    s.starve++;
    say(`Starvation! ${lost} colonist${lost === 1 ? "" : "s"} died (day ${s.starve} of hunger).`);
    // Deaths free no posts: re-clamp jobs so assigned workers never exceed the survivors.
    let left = s.pop;
    for (const j of Object.keys(JOBS)) { s.jobs[j] = Math.min(s.jobs[j], left); left -= s.jobs[j]; }
  }
  // Growth.
  if (s.starve === 0 && s.pop > 0) {
    const cap = housing(s);
    if (s.res.food >= foodNeed(s) * 2 && s.pop < cap) { s.pop++; say("A new colonist joined."); }
  }

  s.active = s.active.map((e) => ({ ...e, left: e.left - 1 })).filter((e) => e.left > 0);
  s.day++;

  if (roll && s.events && s.day <= s.days && s.day > 2 && !s.over && rnd() < DIFFICULTY[s.difficulty].eventChance) {
    const pool = ["drought", "storm", "harvest", "blight", ...(s.day >= 5 ? ["raid", "raid"] : [])];
    s.warning = pool[Math.floor(rnd() * pool.length)];
    say(`Warning: ${EVENT_TEXT[s.warning]}`);
  }

  if (s.pop <= 0) s.over = { completed: false, summary: `The colony perished on day ${s.day - 1}.` };
  else if (s.starve >= STARVE_LIMIT) s.over = { completed: false, summary: `The colony starved after ${STARVE_LIMIT} days without food (day ${s.day - 1}).` };
  else if (s.day > s.days) s.over = { completed: true, summary: `Survived ${s.days} days with ${s.pop} colonists.` };
  s.log = [...(s.over ? [] : [`Day ${s.day}: ${s.pop} colonists, ${s.res.food} food.`]), ...notes, ...s.log].slice(0, 10);
  return s;
}
