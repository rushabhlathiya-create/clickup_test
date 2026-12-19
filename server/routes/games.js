import { Router } from "express";
import { getPool, withTransaction } from "../db.js";
import { HttpError, isObj, queryInt, uint, wrap } from "../lib/http.js";
import { loadGame, requireAuth } from "../middleware.js";
import { unlockAchievements } from "../services/achievements.js";
import { loadData, parsePrefs, scoreRow } from "../services/gameData.js";
import { cleanPrefs } from "../services/gamePrefs.js";
import sessionRoutes from "./sessions.js";

const router = Router();
const parseJson = (v) => (typeof v === "string" ? JSON.parse(v) : v);

const gameCard = (r) => ({
  id: r.id,
  title: r.title,
  category: r.category,
  description: r.description,
  thumbnail: r.thumbnail,
  status: r.status,
  difficulty: r.difficulty,
  featured: !!r.featured,
  config: parseJson(r.config) ?? {},
});

// Catalog of playable games with this user's best score / last played time and global play counts,
// so the dashboard needs a single request.
router.get(
  "/",
  requireAuth,
  wrap(async (req, res) => {
    const [rows] = await getPool().execute(
      `SELECT g.*, COALESCE(p.plays, 0) AS plays, u.high_score, u.games_played, u.last_played_at
         FROM games g
         LEFT JOIN (SELECT game_id, SUM(games_played) AS plays FROM user_game_stats GROUP BY game_id) p ON p.game_id = g.id
         LEFT JOIN user_game_stats u ON u.game_id = g.id AND u.user_id = ?
        WHERE g.status <> 'disabled'
        ORDER BY g.category, g.sort_order, g.title`,
      [req.user.id]
    );
    res.json(
      rows.map((r) => ({
        ...gameCard(r),
        plays: Number(r.plays),
        you: { highScore: r.high_score ?? 0, gamesPlayed: r.games_played ?? 0, lastPlayedAt: r.last_played_at ? r.last_played_at.getTime() : null },
      }))
    );
  })
);

router.get(
  "/categories",
  requireAuth,
  wrap(async (_req, res) => {
    const [rows] = await getPool().execute(
      `SELECT c.id, c.title, c.description, c.icon,
              (SELECT COUNT(*) FROM games g WHERE g.category = c.id AND g.status <> 'disabled') AS gameCount
         FROM game_categories c ORDER BY c.sort_order`
    );
    res.json(rows.map((r) => ({ id: r.id, title: r.title, description: r.description, icon: r.icon, gameCount: Number(r.gameCount) })));
  })
);

const game = Router({ mergeParams: true });
router.use("/:game", requireAuth, loadGame, game);

// Engine limits: top speed 240 km/h (~66.7 m/s), score = floor(distance / 5), levels capped at 12.
const MAX_SCORE = 200_000;
const MAX_LEVEL = 12;
const MAX_DISTANCE = 1_000_000;
const MAX_METRES_PER_SEC = 67;
const DISTANCE_SLACK = 100;
const DURATION_SLACK = 5;
const MAX_PROGRESS_SECONDS = 6 * 60 * 60;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const PERIODS = { all: null, week: 7, day: 1 };

game.get("/", (req, res) => {
  const { id, title, status, config } = req.game;
  res.json({ id, title, status, config });
});

game.use("/sessions", sessionRoutes);

// Everything the game needs on load: stats, last run, saved progress, prefs.
game.get(
  "/data",
  wrap(async (req, res) => res.json(await loadData(getPool(), req.user.id, req.game)))
);

// ---- Scores --------------------------------------------------------------

game.post(
  "/scores",
  wrap(async (req, res) => {
    // Distance-scored games (racing) submit here; other games finish through /sessions.
    if (req.game.config.scoring !== "distance") throw new HttpError(400, "This game saves scores through play sessions.");
    const b = isObj(req.body) ? req.body : {};
    const score = uint(b.score, "score", MAX_SCORE);
    const durationSec = b.durationSec === undefined ? null : uint(Math.round(b.durationSec), "durationSec", MAX_AGE_MS / 1000);
    const level = uint(b.level ?? 1, "level", MAX_LEVEL);
    const distance = uint(Math.round(b.distance ?? 0), "distance", MAX_DISTANCE);
    // The engine scores floor(distance / 5); reject scores the distance can't explain.
    if (score > Math.floor(distance / 5) + 1) throw new HttpError(400, "score is inconsistent with distance.");

    if (b.runId !== undefined && !(typeof b.runId === "string" && /^[0-9a-f]{32}$/.test(b.runId))) {
      throw new HttpError(400, "runId must be a 32-character hex string.");
    }
    const runId = b.runId ?? null;
    // ageMs = how long ago the run finished (clock-skew free); retries of old runs send a larger value.
    const ageMs = b.ageMs === undefined ? 0 : uint(b.ageMs, "ageMs", MAX_AGE_MS);
    const playedAt = new Date(Date.now() - ageMs);

    const out = await withTransaction(async (c) => {
      // Lock the stats row (creating it if needed) so concurrent submissions stay consistent.
      await c.execute("INSERT IGNORE INTO user_game_stats (user_id, game_id) VALUES (?, ?)", [req.user.id, req.game.id]);
      const [[before]] = await c.execute(
        "SELECT high_score FROM user_game_stats WHERE user_id = ? AND game_id = ? FOR UPDATE",
        [req.user.id, req.game.id]
      );
      // Idempotent retry: this run was already saved, so don't count it twice.
      if (runId) {
        const [dup] = await c.execute("SELECT id FROM scores WHERE user_id = ? AND game_id = ? AND run_id = ?", [
          req.user.id, req.game.id, runId,
        ]);
        if (dup.length) return { id: dup[0].id, isNewBest: false, highScore: before.high_score, unlocked: [] };
      }
      // A run can't cover more ground than top speed allows since the previous submission
      // (or account creation), so inflated distances/scores are rejected.
      const [[{ secs }]] = await c.execute(
        `SELECT TIMESTAMPDIFF(SECOND,
                  COALESCE((SELECT MAX(created_at) FROM scores WHERE user_id = ? AND game_id = ?),
                           (SELECT created_at FROM users WHERE id = ?)), NOW()) AS secs`,
        [req.user.id, req.game.id, req.user.id]
      );
      if (distance > Math.max(secs, 0) * MAX_METRES_PER_SEC + DISTANCE_SLACK) {
        throw new HttpError(400, "distance is not achievable in the elapsed time.");
      }
      // Reported play time can't exceed the time since the previous submission (or account creation).
      if (durationSec !== null && durationSec > Math.max(secs, 0) + DURATION_SLACK) {
        throw new HttpError(400, "durationSec is longer than the elapsed time.");
      }
      const [ins] = await c.execute("INSERT INTO scores (user_id, game_id, score, level, distance, run_id, played_at, duration_sec) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", [
        req.user.id, req.game.id, score, level, distance, runId, playedAt, durationSec,
      ]);
      const isNewBest = score > before.high_score;
      await c.execute(
        `UPDATE user_game_stats
            SET best_at = IF(? > high_score, UTC_TIMESTAMP(), best_at),
                high_score = GREATEST(high_score, ?),
                games_played = games_played + 1,
                total_distance = total_distance + ?,
                total_seconds = total_seconds + ?,
                last_played_at = UTC_TIMESTAMP()
          WHERE user_id = ? AND game_id = ?`,
        [score, score, distance, durationSec ?? 0, req.user.id, req.game.id]
      );
      // A finished run ends the saved progress that predates its finish. Progress saved after it
      // (a newer race, when this is a delayed retry) is kept. 1s slack covers DATETIME rounding.
      await c.execute("DELETE FROM game_progress WHERE user_id = ? AND game_id = ? AND updated_at <= ?", [
        req.user.id, req.game.id, new Date(playedAt.getTime() + 1000),
      ]);
      const unlocked = await unlockAchievements(c, req.user.id, req.game.id, { score, completed: false });
      return { id: ins.insertId, isNewBest, highScore: Math.max(before.high_score, score), unlocked };
    });
    res.status(201).json({ ...out, data: await loadData(getPool(), req.user.id, req.game) });
  })
);

game.get(
  "/scores",
  wrap(async (req, res) => {
    const limit = queryInt(req.query.limit, 20, 1, 100);
    const offset = queryInt(req.query.offset, 0, 0, 1_000_000);
    const [rows] = await getPool().query(
      `SELECT id, score, level, distance, created_at FROM scores
        WHERE user_id = ? AND game_id = ? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
      [req.user.id, req.game.id, limit, offset]
    );
    const [[{ total }]] = await getPool().execute(
      "SELECT COUNT(*) AS total FROM scores WHERE user_id = ? AND game_id = ?",
      [req.user.id, req.game.id]
    );
    res.json({ total, items: rows.map(scoreRow) });
  })
);

// Delete one of your own scores and recompute your aggregates.
game.delete(
  "/scores/:id",
  wrap(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, "Invalid score id.");
    await withTransaction(async (c) => {
      await c.execute("INSERT IGNORE INTO user_game_stats (user_id, game_id) VALUES (?, ?)", [req.user.id, req.game.id]);
      await c.execute("SELECT 1 FROM user_game_stats WHERE user_id = ? AND game_id = ? FOR UPDATE", [req.user.id, req.game.id]);
      const [del] = await c.execute("DELETE FROM scores WHERE id = ? AND user_id = ? AND game_id = ?", [id, req.user.id, req.game.id]);
      if (!del.affectedRows) throw new HttpError(404, "Score not found.");
      await c.execute(
        `UPDATE user_game_stats st
            SET st.high_score = COALESCE((SELECT MAX(score) FROM scores WHERE user_id = st.user_id AND game_id = st.game_id), 0),
                st.games_played = (SELECT COUNT(*) FROM scores WHERE user_id = st.user_id AND game_id = st.game_id),
                st.total_distance = (SELECT COALESCE(SUM(distance), 0) FROM scores WHERE user_id = st.user_id AND game_id = st.game_id),
                st.total_seconds = (SELECT COALESCE(SUM(duration_sec), 0) FROM scores WHERE user_id = st.user_id AND game_id = st.game_id),
                st.completions = (SELECT COUNT(*) FROM scores WHERE user_id = st.user_id AND game_id = st.game_id AND completed = 1),
                st.best_at = (SELECT MIN(created_at) FROM scores s2 WHERE s2.user_id = st.user_id AND s2.game_id = st.game_id
                                 AND s2.score = (SELECT MAX(score) FROM scores s3 WHERE s3.user_id = st.user_id AND s3.game_id = st.game_id))
          WHERE st.user_id = ? AND st.game_id = ?`,
        [req.user.id, req.game.id]
      );
    });
    res.json(await loadData(getPool(), req.user.id, req.game));
  })
);

// ---- Leaderboard ---------------------------------------------------------

// ?period=all|week|day  &limit=1..100 (default 10)
game.get(
  "/leaderboard",
  wrap(async (req, res) => {
    const period = req.query.period ?? "all";
    if (!Object.hasOwn(PERIODS, period)) throw new HttpError(400, "period must be all, week or day.");
    const limit = queryInt(req.query.limit, 10, 1, 100);
    const days = PERIODS[period];
    const pool = getPool();

    // Both variants yield (user_id, best, at) rows, ranked by best desc then earliest achieved.
    const source =
      days === null
        ? { sql: "SELECT user_id, high_score AS best, best_at AS at FROM user_game_stats WHERE game_id = ? AND high_score > 0", args: [req.game.id] }
        : {
            sql: `SELECT user_id, MAX(score) AS best, MIN(created_at) AS at FROM scores
                   WHERE game_id = ? AND created_at >= UTC_TIMESTAMP() - INTERVAL ${days} DAY GROUP BY user_id`,
            args: [req.game.id],
          };

    const [rows] = await pool.query(
      `SELECT r.user_id, u.name, r.best, r.rnk FROM (
         SELECT t.*, RANK() OVER (ORDER BY best DESC) AS rnk FROM (${source.sql}) t
       ) r JOIN users u ON u.id = r.user_id
       ORDER BY r.best DESC, r.at ASC, r.user_id ASC LIMIT ${limit}`,
      source.args
    );
    const [mineRows] = await pool.query(
      `SELECT best, (SELECT COUNT(*) FROM (${source.sql}) o WHERE o.best > t.best) + 1 AS rnk
         FROM (${source.sql}) t WHERE t.user_id = ?`,
      [...source.args, ...source.args, req.user.id]
    );
    const mine = mineRows[0];

    res.json({
      period,
      entries: rows.map((r) => ({ rank: Number(r.rnk), name: r.name, score: r.best, isYou: r.user_id === req.user.id })),
      you: mine ? { rank: Number(mine.rnk), score: mine.best } : null,
    });
  })
);

// ---- Progress ------------------------------------------------------------

const fin = (v) => typeof v === "number" && Number.isFinite(v);
function cleanRacingProgress(s) {
  if (!isObj(s) || ![s.playerX, s.speed, s.distance, s.scroll].every(fin) || !Array.isArray(s.enemies) || s.enemies.length > 50) {
    throw new HttpError(400, "Invalid progress state.");
  }
  if (!s.enemies.every((e) => isObj(e) && [e.lane, e.y, e.speed].every(fin))) throw new HttpError(400, "Invalid progress state.");
  return {
    playerX: s.playerX,
    speed: s.speed,
    distance: s.distance,
    scroll: s.scroll,
    enemies: s.enemies.map((e) => ({ lane: e.lane, y: e.y, speed: e.speed, color: typeof e.color === "string" ? e.color.slice(0, 32) : undefined })),
  };
}

// Other games own their state shape: accept any plain JSON object up to ~24 KB.
function cleanGenericProgress(s) {
  if (!isObj(s)) throw new HttpError(400, "Invalid progress state.");
  if (JSON.stringify(s).length > 24_000) throw new HttpError(413, "Progress state is too large.");
  return s;
}
const cleanProgress = (game, s) => (game.config.scoring === "distance" ? cleanRacingProgress(s) : cleanGenericProgress(s));

game.get(
  "/progress",
  wrap(async (req, res) => {
    const [rows] = await getPool().execute("SELECT state, updated_at FROM game_progress WHERE user_id = ? AND game_id = ?", [req.user.id, req.game.id]);
    res.json(rows[0] ? { state: parsePrefs(rows[0].state), updatedAt: rows[0].updated_at.getTime() } : { state: null });
  })
);

game.put(
  "/progress",
  wrap(async (req, res) => {
    const b = isObj(req.body) ? req.body : {};
    const state = cleanProgress(req.game, b.state);
    let playedSeconds = 0;
    if (req.game.config.scoring !== "distance") {
      // Session games only save progress while a run is active: a save that arrives after the run finished
      // (a slow autosave) must not resurrect it.
      const [act] = await getPool().execute(
        `SELECT carried_seconds, TIMESTAMPDIFF(SECOND, started_at, UTC_TIMESTAMP(3)) AS wall
           FROM game_sessions WHERE user_id = ? AND game_id = ? AND status = 'active' ORDER BY id DESC LIMIT 1`,
        [req.user.id, req.game.id]
      );
      if (!act.length) return res.json({ ok: true, ignored: true });
      // Play time is bounded by what the server saw, so it can't be used to widen the score cap.
      const claimed = b.playedSeconds === undefined ? 0 : uint(Math.round(b.playedSeconds), "playedSeconds", MAX_PROGRESS_SECONDS);
      playedSeconds = Math.min(claimed, act[0].carried_seconds + Math.max(Number(act[0].wall), 0) + 2);
    }
    await getPool().execute(
      `INSERT INTO game_progress (user_id, game_id, state, played_seconds, updated_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP())
       ON DUPLICATE KEY UPDATE state = VALUES(state), played_seconds = VALUES(played_seconds), updated_at = UTC_TIMESTAMP()`,
      [req.user.id, req.game.id, JSON.stringify(state), playedSeconds]
    );
    res.json({ ok: true });
  })
);

game.delete(
  "/progress",
  wrap(async (req, res) => {
    await getPool().execute("DELETE FROM game_progress WHERE user_id = ? AND game_id = ?", [req.user.id, req.game.id]);
    res.status(204).end();
  })
);

// ---- Preferences ---------------------------------------------------------

game.patch(
  "/prefs",
  wrap(async (req, res) => {
    const patch = cleanPrefs(req.game.config, req.body);
    await getPool().execute(
      `INSERT INTO user_game_stats (user_id, game_id, prefs) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE prefs = JSON_MERGE_PATCH(COALESCE(prefs, '{}'), VALUES(prefs))`,
      [req.user.id, req.game.id, JSON.stringify(patch)]
    );
    res.json(patch);
  })
);

export default router;
