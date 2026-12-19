// Platform data layer: every call goes through the Node/MySQL API (server/routes/*).
import { api } from "../api/client.js";

const g = (id) => `/games/${encodeURIComponent(id)}`;

export const listGames = () => api("/games");
export const listCategories = () => api("/games/categories");
export const getGame = (id) => api(g(id));

// resume: true credits the play time already spent in the saved run being continued.
// startedAgoSeconds: only for a session created late because the start request failed (measured on the client).
export const startSession = (id, resume = false, startedAgoSeconds) =>
  api(`${g(id)}/sessions`, { method: "POST", body: { resume, startedAgoSeconds } });
export const finishSession = (id, sessionId, result) =>
  api(`${g(id)}/sessions/${sessionId}/finish`, { method: "POST", body: result });

export const getStats = () => api("/users/me/stats");
export const getHistory = ({ game, limit = 20, offset = 0 } = {}) =>
  api(`/users/me/history?limit=${limit}&offset=${offset}${game ? `&game=${encodeURIComponent(game)}` : ""}`);
export const getAchievements = (game) => api(`/achievements${game ? `?game=${encodeURIComponent(game)}` : ""}`);
export const getUserPrefs = () => api("/users/me/preferences");
export const patchUserPrefs = (patch) => api("/users/me/preferences", { method: "PATCH", body: patch });
