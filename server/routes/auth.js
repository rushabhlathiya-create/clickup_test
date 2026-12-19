import { Router } from "express";
import { config } from "../config.js";
import { getPool } from "../db.js";
import { HttpError, isObj, wrap } from "../lib/http.js";
import { DUMMY_HASH, hashPassword, hashToken, newToken, verifyPassword } from "../lib/password.js";
import { requireAuth } from "../middleware.js";
import { cleanEmail, cleanName, cleanPassword } from "../lib/validate.js";

const router = Router();
const body = (req) => (isObj(req.body) ? req.body : {});

router.post(
  "/register",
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
  wrap(async (req, res) => {
    const b = body(req);
    const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
    const password = typeof b.password === "string" ? b.password : "";
    if (!email || !password || password.length > 200) throw new HttpError(400, "Email and password are required.");

    const pool = getPool();
    const [rows] = await pool.execute("SELECT * FROM users WHERE email = ?", [email]);
    const user = rows[0];

    if (user?.locked_until && user.locked_until.getTime() > Date.now()) {
      const wait = Math.ceil((user.locked_until.getTime() - Date.now()) / 1000);
      throw new HttpError(429, `Too many attempts. Try again in ${wait}s.`, { retryAfter: wait });
    }

    // Always hash, even for unknown users, so timing doesn't reveal which emails exist.
    const ok = await verifyPassword(password, user ? user.password_hash : DUMMY_HASH);
    if (!user || !ok) {
      if (user) {
        const now = Date.now();
        const fresh = user.last_failed_at && now - user.last_failed_at.getTime() <= config.failureWindowMs;
        const failures = (fresh ? user.failed_attempts : 0) + 1;
        const lock = failures >= config.maxAttempts;
        await pool.execute("UPDATE users SET failed_attempts = ?, last_failed_at = ?, locked_until = ? WHERE id = ?", [
          lock ? 0 : failures,
          new Date(now),
          lock ? new Date(now + config.lockoutMs) : null,
          user.id,
        ]);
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
