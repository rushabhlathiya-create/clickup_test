import { Router } from "express";
import { config } from "../config.js";
import { getPool } from "../db.js";
import { HttpError, isObj, wrap } from "../lib/http.js";
import { DUMMY_HASH, hashPassword, hashToken, newToken, verifyPassword } from "../lib/password.js";
import { requireAuth } from "../middleware.js";
import { cleanEmail, cleanName, cleanPassword } from "../lib/validate.js";

const router = Router();

async function assertNotLocked(pool, userId) {
  const [rows] = await pool.execute("SELECT locked_until FROM users WHERE id = ?", [userId]);
  const until = rows[0]?.locked_until;
  if (until && until.getTime() > Date.now()) {
    const wait = Math.ceil((until.getTime() - Date.now()) / 1000);
    throw new HttpError(429, `Too many attempts. Try again in ${wait}s.`, { retryAfter: wait });
  }
}

// Per-IP limiter for the unauthenticated endpoints (each request costs a scrypt hash).
const hits = new Map();
function rateLimit(max, windowMs) {
  return (req, _res, next) => {
    const now = Date.now();
    const key = req.ip;
    const e = hits.get(key);
    if (!e || e.reset <= now) hits.set(key, { n: 1, reset: now + windowMs });
    else if (++e.n > max) {
      const wait = Math.ceil((e.reset - now) / 1000);
      return next(new HttpError(429, `Too many requests. Try again in ${wait}s.`, { retryAfter: wait }));
    }
    if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
    next();
  };
}
const authLimit = rateLimit(config.authRateMax, config.authRateWindowMs);

// In-memory failure tracking for emails with no account (same policy as real accounts).
const unknownFails = new Map();
function noteUnknownFailure(email) {
  const now = Date.now();
  const e = unknownFails.get(email);
  const fresh = e && now - e.last <= config.failureWindowMs && e.until <= now;
  const count = (fresh ? e.count : 0) + 1;
  unknownFails.set(
    email,
    count >= config.maxAttempts ? { count: 0, last: now, until: now + config.lockoutMs } : { count, last: now, until: 0 }
  );
  if (unknownFails.size > 10_000) for (const [k, v] of unknownFails) if (now - v.last > config.failureWindowMs) unknownFails.delete(k);
}
const unknownLockRemaining = (email) => Math.max(Math.ceil(((unknownFails.get(email)?.until ?? 0) - Date.now()) / 1000), 0);
const body = (req) => (isObj(req.body) ? req.body : {});

router.post(
  "/register",
  authLimit,
  wrap(async (req, res) => {
    const b = body(req);
    const name = cleanName(b.name);
    const email = cleanEmail(b.email);
    const password = cleanPassword(b.password, true);
    try {
      await getPool().execute("INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)", [
        name,
        email,
        await hashPassword(password),
      ]);
    } catch (err) {
      if (err.code === "ER_DUP_ENTRY") throw new HttpError(409, "An account with this email already exists.");
      throw err;
    }
    res.status(201).json({ ok: true });
  })
);

router.post(
  "/login",
  authLimit,
  wrap(async (req, res) => {
    const b = body(req);
    const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
    const password = typeof b.password === "string" ? b.password : "";
    if (!email || !password || password.length > 200) throw new HttpError(400, "Email and password are required.");

    const pool = getPool();
    const [rows] = await pool.execute("SELECT * FROM users WHERE email = ?", [email]);
    const user = rows[0];

    // Unknown emails get the same lockout behaviour so the 429 doesn't reveal which accounts exist.
    const unknownWait = user ? 0 : unknownLockRemaining(email);
    if (unknownWait > 0) throw new HttpError(429, `Too many attempts. Try again in ${unknownWait}s.`, { retryAfter: unknownWait });

    if (user?.locked_until && user.locked_until.getTime() > Date.now()) {
      const wait = Math.ceil((user.locked_until.getTime() - Date.now()) / 1000);
      throw new HttpError(429, `Too many attempts. Try again in ${wait}s.`, { retryAfter: wait });
    }

    // Always hash, even for unknown users, so timing doesn't reveal which emails exist.
    const ok = await verifyPassword(password, user ? user.password_hash : DUMMY_HASH);
    // Parallel attempts can pass the first check before the lock lands: re-check now.
    if (user) await assertNotLocked(pool, user.id);
    if (!user || !ok) {
      if (user) {
        // Single atomic UPDATE (assignments evaluate left to right): safe under concurrent failures.
        const now = new Date();
        await pool.execute(
          `UPDATE users SET
             failed_attempts = LEAST(250, IF(last_failed_at IS NULL OR last_failed_at < ? OR (locked_until IS NOT NULL AND locked_until < ?), 1, failed_attempts + 1)),
             locked_until = IF(failed_attempts >= ?, IF(locked_until IS NOT NULL AND locked_until >= ?, locked_until, ?),
                               IF(locked_until IS NOT NULL AND locked_until >= ?, locked_until, NULL)),
             last_failed_at = ?
           WHERE id = ?`,
          [
            new Date(now.getTime() - config.failureWindowMs), now,
            config.maxAttempts, now, new Date(now.getTime() + config.lockoutMs), now,
            now, user.id,
          ]
        );
        await assertNotLocked(pool, user.id);
      } else {
        noteUnknownFailure(email);
      }
      throw new HttpError(401, "Invalid email or password.");
    }

    await pool.execute("UPDATE users SET failed_attempts = 0, last_failed_at = NULL, locked_until = NULL WHERE id = ?", [
      user.id,
    ]);
    await pool.execute("DELETE FROM sessions WHERE user_id = ? AND expires_at <= UTC_TIMESTAMP()", [user.id]);

    const token = newToken();
    const expiresAt = new Date(Date.now() + (b.remember === true ? config.rememberMs : config.sessionMs));
    await pool.execute("INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, ?)", [
      user.id,
      hashToken(token),
      expiresAt,
    ]);
    res.json({ name: user.name, email: user.email, token, expiresAt: expiresAt.getTime() });
  })
);

router.get("/me", requireAuth, (req, res) =>
  res.json({ ...req.user, expiresAt: req.sessionExpiresAt.getTime() })
);

router.post(
  "/logout",
  requireAuth,
  wrap(async (req, res) => {
    await getPool().execute("DELETE FROM sessions WHERE token_hash = ?", [hashToken(req.token)]);
    res.json({ ok: true });
  })
);

export default router;
