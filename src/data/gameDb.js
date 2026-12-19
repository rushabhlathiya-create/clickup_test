// Game data layer: every call goes through the Node/MySQL API (see server/routes/games.js).
import { api } from "../api/client.js";

export const defaultRacingData = () => ({
  highScore: 0,
  gamesPlayed: 0,
  totalDistance: 0,
  lastRun: null,
  progress: null,
  prefs: { sound: true },
});

const base = (game) => `/games/${encodeURIComponent(game)}`;

// Stats, last run, saved progress and prefs in one request.
export async function getGameData(game = "racing") {
  const d = await api(`${base(game)}/data`);
  return { ...defaultRacingData(), ...d, prefs: { ...defaultRacingData().prefs, ...d.prefs } };
}

export const submitScore = (game, { score, level, distance, runId, ageMs, durationSec }) =>
  api(`${base(game)}/scores`, { method: "POST", body: { score, level, distance: Math.round(distance), runId, ageMs, durationSec } });

export const saveProgress = (game, state, { playedSeconds, ...opts } = {}) =>
  api(`${base(game)}/progress`, { method: "PUT", body: { state, playedSeconds }, ...opts });

export const clearProgress = (game) => api(`${base(game)}/progress`, { method: "DELETE" });

export const savePrefs = (game, prefs) => api(`${base(game)}/prefs`, { method: "PATCH", body: prefs });

export const getLeaderboard = (game, { period = "all", limit = 10 } = {}) =>
  api(`${base(game)}/leaderboard?period=${encodeURIComponent(period)}&limit=${limit}`);

export const getMyScores = (game, { limit = 20, offset = 0 } = {}) =>
  api(`${base(game)}/scores?limit=${limit}&offset=${offset}`);

export const deleteScore = (game, id) => api(`${base(game)}/scores/${id}`, { method: "DELETE" });

// Account details
export const getProfile = () => api("/users/me");
export const updateProfile = (patch) => api("/users/me", { method: "PATCH", body: patch });
