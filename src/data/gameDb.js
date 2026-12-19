// Game "database": a small per-user store layered on localStorage (the app has no backend).
// Shape: { [email]: { racing: { highScore, gamesPlayed, totalDistance, lastRun, progress, prefs } } }
const DB_KEY = "game_db";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const num = (v, d = 0) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : d);

function readDb() {
  try {
    const db = JSON.parse(localStorage.getItem(DB_KEY));
    return isObj(db) ? db : {};
  } catch {
    return {};
  }
}

function writeDb(db) {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch {
    // Storage full or unavailable: the game keeps working, data just isn't persisted.
  }
}

export const defaultRacingData = () => ({
  highScore: 0,
  gamesPlayed: 0,
  totalDistance: 0,
  lastRun: null,
  progress: null,
  prefs: { sound: true },
});

export function getRacingData(email) {
  const raw = readDb()[email]?.racing;
  const base = defaultRacingData();
  if (!isObj(raw)) return base;
  return {
    highScore: num(raw.highScore),
    gamesPlayed: num(raw.gamesPlayed),
    totalDistance: num(raw.totalDistance),
    lastRun: isObj(raw.lastRun) ? raw.lastRun : null,
    progress: isObj(raw.progress) ? raw.progress : null,
    prefs: { ...base.prefs, ...(isObj(raw.prefs) ? raw.prefs : {}), sound: raw.prefs?.sound !== false },
  };
}

// Merge a patch (or updater fn) into the user's racing record and return the new record.
export function updateRacingData(email, patch) {
  const db = readDb();
  const current = getRacingData(email);
  const next = { ...current, ...(typeof patch === "function" ? patch(current) : patch) };
  db[email] = { ...(isObj(db[email]) ? db[email] : {}), racing: next };
  writeDb(db);
  return next;
}
