import { clamp } from "../../platform/draw.js";

// Helpers for restoring a saved run. `saved` comes from the server and may be any JSON object,
// so games copy only validated values onto freshly built defaults.
export const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
export const isNum = (v) => typeof v === "number" && Number.isFinite(v);
export const pickKey = (table, key, fallback) => (typeof key === "string" && Object.hasOwn(table, key) ? key : fallback);
export const safeColor = (v, fallback) => (typeof v === "string" && /^(hsl\(\d{1,3} \d{1,3}% \d{1,3}%\)|#[0-9a-f]{3,8})$/i.test(v) ? v : fallback);

// Copies finite numbers from src onto target for every key in spec ([min, max, integer?]); other keys keep their default.
export function overlay(target, src, spec) {
  if (!isObj(src)) return target;
  for (const [k, [lo, hi, int]] of Object.entries(spec)) {
    if (isNum(src[k])) target[k] = clamp(int ? Math.round(src[k]) : src[k], lo, hi);
  }
  return target;
}
