import { defaultPrefs } from "./gamePrefs.js";

export const scoreRow = (r) => ({ id: r.id, score: r.score, level: r.level, distance: r.distance, at: r.created_at.getTime() });
export const parsePrefs = (v) => (typeof v === "string" ? JSON.parse(v) : v) || {};

// Everything a game needs on load: stats, last run, saved progress, prefs.
export async function loadData(db, userId, game) {
  const gameId = game.id;
  const [[stats], [last], [prog]] = await Promise.all([
    db.execute("SELECT high_score, games_played, total_distance, total_seconds, completions, prefs FROM user_game_stats WHERE user_id = ? AND game_id = ?", [userId, gameId]),
    db.execute("SELECT id, score, level, distance, COALESCE(played_at, created_at) AS created_at FROM scores WHERE user_id = ? AND game_id = ? ORDER BY COALESCE(played_at, created_at) DESC, id DESC LIMIT 1", [userId, gameId]),
    db.execute("SELECT state, played_seconds FROM game_progress WHERE user_id = ? AND game_id = ?", [userId, gameId]),
  ]);
  const s = stats[0];
  return {
    highScore: s?.high_score ?? 0,
    gamesPlayed: s?.games_played ?? 0,
    totalDistance: Number(s?.total_distance ?? 0),
    totalSeconds: Number(s?.total_seconds ?? 0),
    completions: s?.completions ?? 0,
    lastRun: last[0] ? scoreRow(last[0]) : null,
    progress: prog[0] ? parsePrefs(prog[0].state) : null,
    progressSeconds: prog[0]?.played_seconds ?? 0,
    prefs: { ...defaultPrefs(game.config), ...parsePrefs(s?.prefs) },
  };
}
