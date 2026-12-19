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
  console.log(`Database "${database}" is ready.`);
} finally {
  await c.end();
}
