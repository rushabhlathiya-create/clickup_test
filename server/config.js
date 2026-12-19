const env = process.env;
const int = (v, d) => (Number.isFinite(Number(v)) && v !== undefined && v !== "" ? Number(v) : d);

export const config = {
  port: int(env.PORT, 3001),
  db: {
    host: env.DB_HOST || "127.0.0.1",
    port: int(env.DB_PORT, 3306),
    user: env.DB_USER || "root",
    password: env.DB_PASSWORD || "",
    database: env.DB_NAME || "racing_games",
  },
  sessionMs: 60 * 60 * 1000, // 1 hour
  rememberMs: 7 * 24 * 60 * 60 * 1000, // 7 days
  maxAttempts: 5,
  lockoutMs: 30 * 1000,
  failureWindowMs: 10 * 60 * 1000,
};
