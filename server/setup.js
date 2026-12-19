// Creates the database (if missing) and applies schema.sql. Usage: npm run db:setup
import { readFile } from "node:fs/promises";
import mysql from "mysql2/promise";
import { config } from "./config.js";
import { syncCatalog } from "./catalog/sync.js";

const { database, ...conn } = config.db;
if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error("DB_NAME may only contain letters, digits and underscores.");

const sql = await readFile(new URL("./schema.sql", import.meta.url), "utf8");
const c = await mysql.createConnection({ ...conn, multipleStatements: true });
try {
  await c.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4`);
  await c.changeUser({ database });
  await c.query(sql);
  // Upgrade databases created by earlier versions (CREATE TABLE IF NOT EXISTS skips existing tables).
  const addColumn = async (table, column, ddl) => {
    const [cols] = await c.query(`SHOW COLUMNS FROM \`${table}\` LIKE ?`, [column]);
    if (!cols.length) await c.query(`ALTER TABLE \`${table}\` ADD COLUMN ${column} ${ddl}`);
  };
  await addColumn("scores", "run_id", "CHAR(32) NULL AFTER distance, ADD UNIQUE KEY uq_scores_run (user_id, game_id, run_id)");
  await addColumn("scores", "played_at", "DATETIME(3) NULL");
  await addColumn("scores", "started_at", "DATETIME(3) NULL");
  await addColumn("scores", "duration_sec", "INT UNSIGNED NULL");
  await addColumn("scores", "completed", "TINYINT(1) NULL");
  await addColumn("scores", "session_id", "INT UNSIGNED NULL, ADD UNIQUE KEY uq_scores_session (session_id)");
  await addColumn("user_game_stats", "total_seconds", "BIGINT UNSIGNED NOT NULL DEFAULT 0");
  await addColumn("user_game_stats", "completions", "INT UNSIGNED NOT NULL DEFAULT 0");
  await addColumn("user_game_stats", "last_played_at", "DATETIME NULL");
  await addColumn("game_sessions", "requested_at", "DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)");
  await addColumn("game_sessions", "carried_seconds", "INT UNSIGNED NOT NULL DEFAULT 0");
  await addColumn("game_progress", "played_seconds", "INT UNSIGNED NOT NULL DEFAULT 0");
  await addColumn("games", "category", "VARCHAR(32) NOT NULL DEFAULT 'racing-driving'");
  await addColumn("games", "description", "VARCHAR(500) NOT NULL DEFAULT ''");
  await addColumn("games", "thumbnail", "VARCHAR(100) NOT NULL DEFAULT ''");
  await addColumn("games", "status", "ENUM('active','coming_soon','disabled') NOT NULL DEFAULT 'active'");
  await addColumn("games", "difficulty", "ENUM('easy','medium','hard') NOT NULL DEFAULT 'medium'");
  await addColumn("games", "featured", "TINYINT(1) NOT NULL DEFAULT 0");
  await addColumn("games", "sort_order", "SMALLINT UNSIGNED NOT NULL DEFAULT 0");
  await addColumn("games", "config", "JSON NULL");
  // Categories must exist before the games.category foreign key can be added to an old table.
  const [[{ n }]] = await c.query(
    "SELECT COUNT(*) AS n FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = ? AND TABLE_NAME = 'games' AND CONSTRAINT_NAME = 'fk_games_category'",
    [database]
  );
  await c.execute("INSERT IGNORE INTO game_categories (id, title) VALUES ('racing-driving', 'Racing & Driving')");
  if (!n) {
    await c.query("ALTER TABLE games ADD KEY idx_games_category (category, sort_order), ADD CONSTRAINT fk_games_category FOREIGN KEY (category) REFERENCES game_categories (id)");
  }
  await syncCatalog(c);
  console.log(`Database "${database}" is ready.`);
} finally {
  await c.end();
}
