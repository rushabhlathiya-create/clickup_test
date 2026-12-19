import { HttpError, isObj } from "../lib/http.js";

// Per-game settings are declared in the catalog (config.settings); the API validates against them.
export function defaultPrefs(config) {
  return Object.fromEntries((config.settings ?? []).map((s) => [s.key, s.default]));
}

function cleanValue(s, v) {
  if (s.type === "boolean") {
    if (typeof v !== "boolean") throw new HttpError(400, `${s.key} must be a boolean.`);
    return v;
  }
  if (s.type === "select") {
    const ok = (s.options ?? []).some((o) => (typeof o === "object" ? o.value : o) === v);
    if (!ok) throw new HttpError(400, `${s.key} must be one of the allowed options.`);
    return v;
  }
  if (typeof v !== "number" || !Number.isFinite(v) || v < s.min || v > s.max) {
    throw new HttpError(400, `${s.key} must be a number between ${s.min} and ${s.max}.`);
  }
  return v;
}

// Returns only known, valid settings; unknown keys are rejected.
export function cleanPrefs(config, body) {
  if (!isObj(body) || !Object.keys(body).length) throw new HttpError(400, "No settings provided.");
  const defs = new Map((config.settings ?? []).map((s) => [s.key, s]));
  const out = {};
  for (const [k, v] of Object.entries(body)) {
    if (!defs.has(k)) throw new HttpError(400, `Unknown setting: ${k}.`);
    out[k] = cleanValue(defs.get(k), v);
  }
  return out;
}
