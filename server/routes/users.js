import { Router } from "express";
import { getPool } from "../db.js";
import { HttpError, isObj, wrap } from "../lib/http.js";
import { hashPassword, hashToken, verifyPassword } from "../lib/password.js";
import { cleanEmail, cleanName, cleanPassword } from "../lib/validate.js";
import { requireAuth } from "../middleware.js";

const router = Router();
router.use(requireAuth);

const publicUser = (r) => ({ id: r.id, name: r.name, email: r.email, createdAt: r.created_at });

router.get(
  "/me",
  wrap(async (req, res) => {
    const [rows] = await getPool().execute("SELECT id, name, email, created_at FROM users WHERE id = ?", [req.user.id]);
    res.json(publicUser(rows[0]));
  })
);

// Update name / email / password. Changing the password requires currentPassword
// and signs out every other session.
router.patch(
  "/me",
  wrap(async (req, res) => {
    const b = isObj(req.body) ? req.body : {};
    const sets = [];
    const vals = [];
    if (b.name !== undefined) (sets.push("name = ?"), vals.push(cleanName(b.name)));
    if (b.email !== undefined) (sets.push("email = ?"), vals.push(cleanEmail(b.email)));
    let newHash = null;
    if (b.newPassword !== undefined) {
      const [rows] = await getPool().execute("SELECT password_hash FROM users WHERE id = ?", [req.user.id]);
      if (typeof b.currentPassword !== "string" || !(await verifyPassword(b.currentPassword, rows[0].password_hash))) {
        throw new HttpError(403, "Current password is incorrect.");
      }
      newHash = await hashPassword(cleanPassword(b.newPassword, true));
      sets.push("password_hash = ?");
      vals.push(newHash);
    }
    if (!sets.length) throw new HttpError(400, "Nothing to update.");
    try {
      await getPool().execute(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`, [...vals, req.user.id]);
    } catch (err) {
      if (err.code === "ER_DUP_ENTRY") throw new HttpError(409, "An account with this email already exists.");
      throw err;
    }
    if (newHash) {
      await getPool().execute("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?", [
        req.user.id,
        hashToken(req.token),
      ]);
    }
    const [rows] = await getPool().execute("SELECT id, name, email, created_at FROM users WHERE id = ?", [req.user.id]);
    res.json(publicUser(rows[0]));
  })
);

// Delete the account and all its data (FK cascades).
router.delete(
  "/me",
  wrap(async (req, res) => {
    const [rows] = await getPool().execute("SELECT password_hash FROM users WHERE id = ?", [req.user.id]);
    const pw = isObj(req.body) ? req.body.password : undefined;
    if (typeof pw !== "string" || !(await verifyPassword(pw, rows[0].password_hash))) {
      throw new HttpError(403, "Password is incorrect.");
    }
    await getPool().execute("DELETE FROM users WHERE id = ?", [req.user.id]);
    res.status(204).end();
  })
);

export default router;
