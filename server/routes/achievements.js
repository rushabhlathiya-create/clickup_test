import { Router } from "express";
import { getPool } from "../db.js";
import { wrap } from "../lib/http.js";
import { requireAuth } from "../middleware.js";

const router = Router();
router.use(requireAuth);

// All achievements with this user's unlock state. ?game=<id> limits to one game (+ platform-wide).
router.get(
  "/",
  wrap(async (req, res) => {
    const game = typeof req.query.game === "string" ? req.query.game : null;
    const [rows] = await getPool().execute(
      `SELECT a.id, a.game_id, a.title, a.description, a.icon, a.metric, a.threshold, a.points, ua.unlocked_at
         FROM achievements a LEFT JOIN user_achievements ua ON ua.achievement_id = a.id AND ua.user_id = ?
        WHERE (? IS NULL OR a.game_id = ? OR a.game_id IS NULL)
        ORDER BY a.game_id IS NOT NULL, a.game_id, a.threshold`,
      [req.user.id, game, game]
    );
    const items = rows.map((r) => ({
      id: r.id, gameId: r.game_id, title: r.title, description: r.description, icon: r.icon,
      points: r.points, unlockedAt: r.unlocked_at ? r.unlocked_at.getTime() : null,
    }));
    res.json({ items, points: items.reduce((n, a) => n + (a.unlockedAt ? a.points : 0), 0) });
  })
);

export default router;
