import { buildAchievements, CATEGORIES, GAME_CATALOG } from "./index.js";

// Upserts categories, games and achievements from the code catalog into MySQL (idempotent).
// Games removed from the catalog are set to 'disabled' (rows stay so history survives).
export async function syncCatalog(c) {
  for (const [i, cat] of CATEGORIES.entries()) {
    await c.execute(
      `INSERT INTO game_categories (id, title, description, icon, sort_order) VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE title = VALUES(title), description = VALUES(description), icon = VALUES(icon), sort_order = VALUES(sort_order)`,
      [cat.id, cat.title, cat.description, cat.icon, i]
    );
  }
  for (const g of GAME_CATALOG) {
    await c.execute(
      `INSERT INTO games (id, title, category, description, thumbnail, status, difficulty, featured, sort_order, config)
       VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE title = VALUES(title), category = VALUES(category), description = VALUES(description),
         thumbnail = VALUES(thumbnail), status = 'active', difficulty = VALUES(difficulty), featured = VALUES(featured),
         sort_order = VALUES(sort_order), config = VALUES(config)`,
      [g.id, g.title, g.category, g.description, g.thumbnail, g.difficulty, g.featured ? 1 : 0, g.sortOrder, JSON.stringify(g.config)]
    );
  }
  await c.query("UPDATE games SET status = 'disabled' WHERE id NOT IN (?)", [GAME_CATALOG.map((g) => g.id)]);
  for (const a of buildAchievements()) {
    await c.execute(
      `INSERT INTO achievements (id, game_id, title, description, icon, metric, threshold, points) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE title = VALUES(title), description = VALUES(description), icon = VALUES(icon),
         metric = VALUES(metric), threshold = VALUES(threshold), points = VALUES(points)`,
      [a.id, a.gameId, a.title, a.description, a.icon, a.metric, a.threshold, a.points]
    );
  }
}
