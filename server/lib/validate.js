import { HttpError } from "./http.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function cleanName(v) {
  const name = typeof v === "string" ? v.trim() : "";
  if (!name) throw new HttpError(400, "Name is required.");
  if (name.length > 100) throw new HttpError(400, "Name must be at most 100 characters.");
  return name;
}

export function cleanEmail(v) {
  const email = typeof v === "string" ? v.trim().toLowerCase() : "";
  if (!EMAIL_RE.test(email) || email.length > 254) throw new HttpError(400, "Enter a valid email address.");
  return email;
}

export function cleanPassword(v, isNew) {
  if (typeof v !== "string" || !v) throw new HttpError(400, "Password is required.");
  if (isNew && v.length < 8) throw new HttpError(400, "Use at least 8 characters.");
  if (v.length > 200) throw new HttpError(400, "Password is too long.");
  return v;
}
