const env = process.env;
const int = (v, d) => (Number.isFinite(Number(v)) && v !== undefined && v !== "" ? Number(v) : d);

// Credentials must be set explicitly (an empty DB_PASSWORD is allowed if set to "").
if (!env.DB_USER || env.DB_PASSWORD === undefined) {
  throw new Error("Set DB_USER and DB_PASSWORD (see .env.example).");
}

export const config = {
  port: int(env.PORT, 3001),
  // Number of reverse-proxy hops to trust for the client IP (X-Forwarded-For); 0 = none.
  trustProxy: int(env.TRUST_PROXY, 0),
  db: {
    host: env.DB_HOST || "127.0.0.1",
    port: int(env.DB_PORT, 3306),
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME || "racing_games",
  },
  sessionMs: 60 * 60 * 1000, // 1 hour
  rememberMs: 7 * 24 * 60 * 60 * 1000, // 7 days
  authRateMax: int(env.AUTH_RATE_MAX, 60), // /auth/register + /auth/login requests per IP per window
  authRateWindowMs: 10 * 60 * 1000,
  maxAttempts: 5,
  lockoutMs: 30 * 1000,
  failureWindowMs: 10 * 60 * 1000,
};
