export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

// Wrap async route handlers so rejections reach the error middleware.
export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// Strict non-negative integer within [0, max]; throws a 400 otherwise.
export function uint(value, field, max) {
  if (!Number.isInteger(value) || value < 0 || value > max) {
    throw new HttpError(400, `${field} must be an integer between 0 and ${max}.`);
  }
  return value;
}

// Parse a query-string integer with default and clamp.
export function queryInt(value, def, min, max) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return def;
  return Math.min(Math.max(n, min), max);
}
