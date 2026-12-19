import mysql from "mysql2/promise";
import { config } from "./config.js";

let pool;

export function getPool() {
  pool ??= mysql.createPool({
    ...config.db,
    waitForConnections: true,
    connectionLimit: 10,
    charset: "utf8mb4",
    dateStrings: false,
    timezone: "Z",
  });
  return pool;
}

export async function closePool() {
  await pool?.end();
  pool = undefined;
}

// Run fn(conn) inside a transaction; commits on success, rolls back on any error.
export async function withTransaction(fn) {
  const conn = await getPool().getConnection();
  try {
    await conn.beginTransaction();
    const out = await fn(conn);
    await conn.commit();
    return out;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}
