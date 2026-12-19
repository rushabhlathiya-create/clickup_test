import { HttpError, isObj } from "../lib/http.js";

export const DEFAULT_USER_PREFS = { sound: true, reducedMotion: false, touchControls: "auto" };

export function cleanUserPrefs(body) {
  if (!isObj(body) || !Object.keys(body).length) throw new HttpError(400, "No preferences provided.");
  const out = {};
  for (const [k, v] of Object.entries(body)) {
    if (k === "sound" || k === "reducedMotion") {
      if (typeof v !== "boolean") throw new HttpError(400, `${k} must be a boolean.`);
    } else if (k === "touchControls") {
      if (!["auto", "on", "off"].includes(v)) throw new HttpError(400, "touchControls must be auto, on or off.");
    } else {
      throw new HttpError(400, `Unknown preference: ${k}.`);
    }
    out[k] = v;
  }
  return out;
}
