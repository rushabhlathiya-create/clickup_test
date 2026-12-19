import { getPool } from "./db.js";
import { HttpError, wrap } from "./lib/http.js";
import { hashToken } from "./lib/password.js";

// Requires "Authorization: Bearer <token>"; attaches req.user and req.token.
export const requireAuth = wrap(async (req, _res, next) => {
  const m = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization || "");
  if (!m) throw new HttpError(401, "Authentication required.");
  const [rows] = await getPool().execute(
    `SELECT u.id, u.name, u.email, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP()`,
    [hashToken(m[1])]
  );
  if (!rows.length) throw new HttpError(401, "Session expired. Please log in again.");
  req.user = { id: rows[0].id, name: rows[0].name, email: rows[0].email };
  req.token = m[1];
  req.sessionExpiresAt = rows[0].expires_at;
  next();
});

// Loads :game and 404s on unknown game ids.
export const loadGame = wrap(async (req, _res, next) => {
  const [rows] = await getPool().execute("SELECT id, title, status, config FROM games WHERE id = ?", [req.params.game]);
  if (!rows.length || rows[0].status === "disabled") throw new HttpError(404, "Unknown game.");
  const config = typeof rows[0].config === "string" ? JSON.parse(rows[0].config) : rows[0].config;
  req.game = { id: rows[0].id, title: rows[0].title, status: rows[0].status, config: config || {} };
  next();
});

export function notFound(_req, _res, next) {
  next(new HttpError(404, "Not found."));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  if (err.type === "entity.parse.failed") err = new HttpError(400, "Invalid JSON body.");
  if (err.type === "entity.too.large") err = new HttpError(413, "Request body too large.");
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, ...(err.details && { details: err.details }) });
  }
  console.error(err);
  res.status(500).json({ error: "Internal server error." });
}
