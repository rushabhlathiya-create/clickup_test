import { Router } from "express";
import { getPool, withTransaction } from "../db.js";
import { HttpError, isObj, uint, wrap } from "../lib/http.js";
import { loadData } from "../services/gameData.js";
import { unlockAchievements } from "../services/achievements.js";

// Mounted at /api/games/:game/sessions. A session = one play of a catalog game:
// start -> (play, save progress) -> finish with the result. Duration is measured by the server.
const router = Router({ mergeParams: true });

const DEFAULT_MAX_SCORE = 1_000_000;
const SCORE_SLACK = 50;
const MAX_SESSION_SEC = 6 * 60 * 60;
const MAX_OPEN_SESSIONS = 100;
const MAX_STARTS_PER_MINUTE = 30;
const MAX_BACKDATE_SEC = 1800; // a session created late (its start request failed) may claim up to this much earlier start
const MIN_SESSION_SEC = 2; // a finish sooner than this cannot be a real run (stops start/finish loops)

router.post(
  "/",
  wrap(async (req, res) => {
    if (req.game.status !== "active") throw new HttpError(403, "This game is not available yet.");
    if (req.game.config.scoring === "distance") throw new HttpError(400, "This game saves scores directly.");
    const b = isObj(req.body) ? req.body : {};
    const pool = getPool();
    const [[{ recent }]] = await pool.execute("SELECT COUNT(*) AS recent FROM game_sessions WHERE user_id = ? AND requested_at > NOW(3) - INTERVAL 1 MINUTE", [req.user.id]);
    if (recent >= MAX_STARTS_PER_MINUTE) throw new HttpError(429, "Too many game starts. Please wait a moment.");
    // A new start supersedes this user's unfinished sessions of the same game (restart, exit, closed tab),
    // and old unfinished/finished rows elsewhere are pruned.
    await pool.execute("DELETE FROM game_sessions WHERE user_id = ? AND game_id = ? AND status = 'active'", [req.user.id, req.game.id]);
    await pool.execute("DELETE FROM game_sessions WHERE user_id = ? AND ((status = 'active' AND started_at < UTC_TIMESTAMP() - INTERVAL 1 DAY) OR (status = 'finished' AND started_at < UTC_TIMESTAMP() - INTERVAL 90 DAY))", [req.user.id]);
    // Continuing a saved run: credit the play time already spent in it so the score cap covers the whole run.
    // Set by a client whose start request failed: the run began this many seconds ago.
    const backdate = b.startedAgoSeconds === undefined ? 0 : uint(Math.round(b.startedAgoSeconds), "startedAgoSeconds", MAX_BACKDATE_SEC);
    let carried = 0;
    if (b.resume === true) {
      const [prog] = await pool.execute("SELECT played_seconds FROM game_progress WHERE user_id = ? AND game_id = ?", [req.user.id, req.game.id]);
      carried = prog[0]?.played_seconds ?? 0;
    }
    const [[{ open }]] = await getPool().execute("SELECT COUNT(*) AS open FROM game_sessions WHERE user_id = ? AND status = 'active'", [req.user.id]);
    if (open >= MAX_OPEN_SESSIONS) throw new HttpError(429, "Too many unfinished sessions. Finish or wait for old ones to expire.");
    const [ins] = await getPool().execute("INSERT INTO game_sessions (user_id, game_id, started_at, carried_seconds) VALUES (?, ?, DATE_SUB(UTC_TIMESTAMP(3), INTERVAL ? SECOND), ?)", [req.user.id, req.game.id, backdate, carried]);
    // Starting a game counts as "recently played" even if it is never finished.
    await getPool().execute(
      `INSERT INTO user_game_stats (user_id, game_id, last_played_at) VALUES (?, ?, UTC_TIMESTAMP())
       ON DUPLICATE KEY UPDATE last_played_at = UTC_TIMESTAMP()`,
      [req.user.id, req.game.id]
    );
    res.status(201).json({ sessionId: ins.insertId });
  })
);

router.post(
  "/:id/finish",
  wrap(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, "Invalid session id.");
    const b = isObj(req.body) ? req.body : {};
    const cfg = req.game.config;
    const score = uint(b.score, "score", cfg.maxScore ?? DEFAULT_MAX_SCORE);
    const level = uint(b.level ?? 1, "level", 1000);
    if (b.completed !== undefined && typeof b.completed !== "boolean") throw new HttpError(400, "completed must be a boolean.");
    const completed = !!b.completed;
    const activeSeconds = uint(Math.round(b.activeSeconds ?? 0), "activeSeconds", MAX_SESSION_SEC);

    const out = await withTransaction(async (c) => {
      const [sess] = await c.execute(
        "SELECT id, status, started_at, carried_seconds, TIMESTAMPDIFF(MICROSECOND, started_at, UTC_TIMESTAMP(3)) / 1000000 AS wall FROM game_sessions WHERE id = ? AND user_id = ? AND game_id = ? FOR UPDATE",
        [id, req.user.id, req.game.id]
      );
      if (!sess.length) throw new HttpError(404, "Session not found.");
      await c.execute("INSERT IGNORE INTO user_game_stats (user_id, game_id) VALUES (?, ?)", [req.user.id, req.game.id]);
      const [[before]] = await c.execute("SELECT high_score FROM user_game_stats WHERE user_id = ? AND game_id = ? FOR UPDATE", [req.user.id, req.game.id]);
      if (sess[0].status === "finished") {
        // Idempotent retry of a finished session: report the stored run, count nothing twice.
        const [[row]] = await c.execute("SELECT id, score FROM scores WHERE session_id = ?", [id]);
        if (!row) throw new HttpError(409, "This session's score was deleted.");
        return { id: row.id, score: row.score, isNewBest: false, highScore: before.high_score, unlocked: [], duplicate: true };
      }
      const wall = Math.max(Number(sess[0].wall), 0);
      if (wall < MIN_SESSION_SEC) throw new HttpError(400, "The run was too short to record.");
      const total = wall + sess[0].carried_seconds; // time on the clock for the whole run, including a continued save
      if (activeSeconds > total + 2) throw new HttpError(400, "Reported play time exceeds the session length.");
      if (cfg.maxScorePerSecond && score > cfg.maxScorePerSecond * total + SCORE_SLACK) {
        throw new HttpError(400, "Score is not achievable in the elapsed time.");
      }
      const [ins] = await c.execute(
        `INSERT INTO scores (user_id, game_id, score, level, distance, played_at, started_at, duration_sec, completed, session_id)
         VALUES (?, ?, ?, ?, 0, UTC_TIMESTAMP(3), ?, ?, ?, ?)`,
        [req.user.id, req.game.id, score, level, sess[0].started_at, activeSeconds, completed ? 1 : 0, id]
      );
      await c.execute("UPDATE game_sessions SET status = 'finished', ended_at = UTC_TIMESTAMP(3) WHERE id = ?", [id]);
      const isNewBest = score > before.high_score;
      await c.execute(
        `UPDATE user_game_stats
            SET best_at = IF(? > high_score, UTC_TIMESTAMP(), best_at),
                high_score = GREATEST(high_score, ?),
                games_played = games_played + 1,
                total_seconds = total_seconds + ?,
                completions = completions + ?,
                last_played_at = UTC_TIMESTAMP()
          WHERE user_id = ? AND game_id = ?`,
        [score, score, activeSeconds, completed ? 1 : 0, req.user.id, req.game.id]
      );
      // The run is over, so the saved mid-run state no longer applies.
      await c.execute("DELETE FROM game_progress WHERE user_id = ? AND game_id = ?", [req.user.id, req.game.id]);
      const unlocked = await unlockAchievements(c, req.user.id, req.game.id, { score, completed });
      return { id: ins.insertId, score, isNewBest, highScore: Math.max(before.high_score, score), unlocked };
    });

    const [[{ better }]] = await getPool().execute(
      "SELECT COUNT(*) AS better FROM user_game_stats WHERE game_id = ? AND high_score > ?",
      [req.game.id, out.highScore]
    );
    res.status(out.duplicate ? 200 : 201).json({ ...out, rank: Number(better) + 1, data: await loadData(getPool(), req.user.id, req.game) });
  })
);

export default router;
