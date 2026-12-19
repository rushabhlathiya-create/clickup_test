// Creates the database (if missing) and applies schema.sql. Usage: npm run db:setup
import { readFile } from "node:fs/promises";
import mysql from "mysql2/promise";
import { config } from "./config.js";

const { database, ...conn } = config.db;
if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error("DB_NAME may only contain letters, digits and underscores.");

const sql = await readFile(new URL("./schema.sql", import.meta.url), "utf8");
const c = await mysql.createConnection({ ...conn, multipleStatements: true });
try {
  await c.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4`);
  await c.changeUser({ database });
  await c.query(sql);
  // Upgrade databases created before scores.run_id existed.
  const [cols] = await c.query("SHOW COLUMNS FROM scores LIKE 'run_id'");
  if (!cols.length) {
    await c.query(
      "ALTER TABLE scores ADD COLUMN run_id CHAR(32) NULL AFTER distance, ADD UNIQUE KEY uq_scores_run (user_id, game_id, run_id)"
    );
  }
  const [played] = await c.query("SHOW COLUMNS FROM scores LIKE 'played_at'");
  if (!played.length) await c.query("ALTER TABLE scores ADD COLUMN played_at DATETIME(3) NULL AFTER run_id");
  console.log(`Database "${database}" is ready.`);
} finally {
  await c.end();
}
