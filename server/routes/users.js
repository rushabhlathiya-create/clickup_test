import { Router } from "express";
import { getPool } from "../db.js";
import { HttpError, isObj, queryInt, wrap } from "../lib/http.js";
import { hashPassword, hashToken, verifyPassword } from "../lib/password.js";
import { cleanEmail, cleanName, cleanPassword } from "../lib/validate.js";
import { cleanUserPrefs, DEFAULT_USER_PREFS } from "../services/userPrefs.js";
import { requireAuth } from "../middleware.js";

const router = Router();
router.use(requireAuth);

const publicUser = (r) => ({ id: r.id, name: r.name, email: r.email, createdAt: r.created_at });

router.get(
  "/me",
  wrap(async (req, res) => {
    const [rows] = await getPool().execute("SELECT id, name, email, created_at FROM users WHERE id = ?", [req.user.id]);
    res.json(publicUser(rows[0]));
  })
);

// Update name / email / password. Changing the password requires currentPassword
// and signs out every other session.
router.patch(
  "/me",
  wrap(async (req, res) => {
    const b = isObj(req.body) ? req.body : {};
    const sets = [];
    const vals = [];
    if (b.name !== undefined) (sets.push("name = ?"), vals.push(cleanName(b.name)));
    if (b.email !== undefined) (sets.push("email = ?"), vals.push(cleanEmail(b.email)));
    let newHash = null;
    if (b.newPassword !== undefined) {
      const [rows] = await getPool().execute("SELECT password_hash FROM users WHERE id = ?", [req.user.id]);
      if (typeof b.currentPassword !== "string" || !(await verifyPassword(b.currentPassword, rows[0].password_hash))) {
        throw new HttpError(403, "Current password is incorrect.");
      }
      newHash = await hashPassword(cleanPassword(b.newPassword, true));
      sets.push("password_hash = ?");
      vals.push(newHash);
    }
    if (!sets.length) throw new HttpError(400, "Nothing to update.");
    try {
      await getPool().execute(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`, [...vals, req.user.id]);
    } catch (err) {
      if (err.code === "ER_DUP_ENTRY") throw new HttpError(409, "An account with this email already exists.");
      throw err;
    }
    if (newHash) {
      await getPool().execute("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?", [
        req.user.id,
        hashToken(req.token),
      ]);
    }
    const [rows] = await getPool().execute("SELECT id, name, email, created_at FROM users WHERE id = ?", [req.user.id]);
    res.json(publicUser(rows[0]));
  })
);

// Account-wide preferences (sound, reduced motion, touch controls).
router.get(
  "/me/preferences",
  wrap(async (req, res) => {
    const [rows] = await getPool().execute("SELECT prefs FROM user_preferences WHERE user_id = ?", [req.user.id]);
    const saved = rows[0] ? (typeof rows[0].prefs === "string" ? JSON.parse(rows[0].prefs) : rows[0].prefs) : {};
    res.json({ ...DEFAULT_USER_PREFS, ...saved });
  })
);

router.patch(
  "/me/preferences",
  wrap(async (req, res) => {
    const patch = cleanUserPrefs(req.body);
    await getPool().execute(
      `INSERT INTO user_preferences (user_id, prefs) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE prefs = JSON_MERGE_PATCH(prefs, VALUES(prefs))`,
      [req.user.id, JSON.stringify(patch)]
    );
    const [rows] = await getPool().execute("SELECT prefs FROM user_preferences WHERE user_id = ?", [req.user.id]);
    const saved = typeof rows[0].prefs === "string" ? JSON.parse(rows[0].prefs) : rows[0].prefs;
    res.json({ ...DEFAULT_USER_PREFS, ...saved });
  })
);

// Totals and per-game numbers for the profile page.
router.get(
  "/me/stats",
  wrap(async (req, res) => {
    const pool = getPool();
    const [perGame] = await pool.execute(
      `SELECT s.game_id, g.title, g.category, g.thumbnail, s.high_score, s.games_played, s.total_seconds, s.completions, s.last_played_at
         FROM user_game_stats s JOIN games g ON g.id = s.game_id
        WHERE s.user_id = ? AND (s.games_played > 0 OR s.last_played_at IS NOT NULL)
        ORDER BY s.last_played_at DESC, s.game_id`,
      [req.user.id]
    );
    const [[ach]] = await pool.execute(
      `SELECT COUNT(*) AS unlocked, COALESCE(SUM(a.points), 0) AS points
         FROM user_achievements ua JOIN achievements a ON a.id = ua.achievement_id WHERE ua.user_id = ?`,
      [req.user.id]
    );
    const games = perGame.map((r) => ({
      gameId: r.game_id, title: r.title, category: r.category, thumbnail: r.thumbnail, highScore: r.high_score,
      gamesPlayed: r.games_played, totalSeconds: Number(r.total_seconds), completions: r.completions,
      lastPlayedAt: r.last_played_at ? r.last_played_at.getTime() : null,
    }));
    res.json({
      totals: {
        gamesPlayed: games.reduce((n, g) => n + g.gamesPlayed, 0),
        totalSeconds: games.reduce((n, g) => n + g.totalSeconds, 0),
        distinctGames: games.filter((g) => g.gamesPlayed > 0).length,
        completions: games.reduce((n, g) => n + g.completions, 0),
        achievementsUnlocked: Number(ach.unlocked),
        points: Number(ach.points),
      },
      highestScores: [...games].filter((g) => g.highScore > 0).sort((a, b) => b.highScore - a.highScore).slice(0, 10),
      recentGames: games.filter((g) => g.lastPlayedAt).slice(0, 8),
      games,
    });
  })
);

// Gameplay history (newest first): ?game=<id>&limit=&offset=
router.get(
  "/me/history",
  wrap(async (req, res) => {
    const limit = queryInt(req.query.limit, 20, 1, 100);
    const offset = queryInt(req.query.offset, 0, 0, 1_000_000);
    const game = typeof req.query.game === "string" ? req.query.game : null;
    const [rows] = await getPool().query(
      `SELECT s.id, s.game_id, g.title, s.score, s.level, s.completed, s.duration_sec, s.started_at,
              COALESCE(s.played_at, s.created_at) AS ended_at
         FROM scores s JOIN games g ON g.id = s.game_id
        WHERE s.user_id = ? AND (? IS NULL OR s.game_id = ?)
        ORDER BY ended_at DESC, s.id DESC LIMIT ? OFFSET ?`,
      [req.user.id, game, game, limit, offset]
    );
    const [[{ total }]] = await getPool().execute(
      "SELECT COUNT(*) AS total FROM scores WHERE user_id = ? AND (? IS NULL OR game_id = ?)",
      [req.user.id, game, game]
    );
    res.json({
      total,
      items: rows.map((r) => ({
        id: r.id, gameId: r.game_id, title: r.title, score: r.score, level: r.level,
        completed: r.completed === null ? null : !!r.completed,
        durationSec: r.duration_sec, startedAt: r.started_at ? r.started_at.getTime() : null, endedAt: r.ended_at.getTime(),
      })),
    });
  })
);

// Delete the account and all its data (FK cascades).
router.delete(
  "/me",
  wrap(async (req, res) => {
    const [rows] = await getPool().execute("SELECT password_hash FROM users WHERE id = ?", [req.user.id]);
    const pw = isObj(req.body) ? req.body.password : undefined;
    if (typeof pw !== "string" || !(await verifyPassword(pw, rows[0].password_hash))) {
      throw new HttpError(403, "Password is incorrect.");
    }
    await getPool().execute("DELETE FROM users WHERE id = ?", [req.user.id]);
    res.status(204).end();
  })
);

export default router;
