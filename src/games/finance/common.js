// Shared helpers for the finance/card games: seeded per-turn randomness, money formatting and
// the "action returns the next state" convention (invalid actions return the same state plus an error notice).
import { createRandom } from "../../platform/random.js";

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const round2 = (v) => Math.round(v * 100) / 100;
export const clone = (s) => JSON.parse(JSON.stringify(s));

// Deterministic generator for (seed, turn, salt): the same state always replays the same future,
// which keeps snapshots small (no PRNG internals to store) and the logic testable.
export function rngFor(seed, turn, salt = 0) {
  let h = (seed ^ Math.imul(turn + 1, 0x9e3779b1) ^ Math.imul(salt + 7, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  return createRandom(h ^ (h >>> 16));
}

// Standard normal sample (Box-Muller).
export function gauss(rnd) {
  const u = Math.max(rnd(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
}

export function weightedPick(rnd, entries) {
  const total = entries.reduce((a, [, w]) => a + w, 0);
  let r = rnd() * total;
  for (const [value, w] of entries) {
    r -= w;
    if (r < 0) return value;
  }
  return entries[entries.length - 1][0];
}

export const fail = (s, text) => ({ ...s, notice: { type: "error", text } });
export const note = (s, text, type = "ok") => ({ ...s, notice: { type, text } });

export const money = (n) => `${n < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
export const pct = (v, digits = 1) => `${(v * 100).toFixed(digits)}%`;

export const newSeed = () => (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;

// Saved snapshots come from the server and may be any JSON, so every game supplies a validate(saved) that
// checks types, ranges and cross-references. A snapshot is accepted only if that validator returns true.
export const isObj = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
export const isNum = (v) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1e12;
export const isInt = (v, lo = 0, hi = 1e9) => Number.isInteger(v) && v >= lo && v <= hi;
export const isStr = (v) => typeof v === "string" && v.length <= 500;
export const isList = (v, max = 500) => Array.isArray(v) && v.length <= max;
export const allNum = (o, keys) => isObj(o) && keys.every((k) => isNum(o[k]));
// Fields every finance snapshot shares: version/kind, seed, a still-running run and a well-formed notice.
export const baseValid = (s, kind) => isObj(s) && s.v === 1 && s.kind === kind && isInt(s.seed, 0, 0xffffffff) && s.over === null
  && (s.notice === null || (isObj(s.notice) && isStr(s.notice.type) && isStr(s.notice.text)));

export const isSaved = (saved, kind, validate) => {
  if (!saved || typeof saved !== "object" || saved.v !== 1 || saved.kind !== kind) return false;
  if (!validate) return false;
  try {
    return validate(saved) === true;
  } catch {
    return false;
  }
};
