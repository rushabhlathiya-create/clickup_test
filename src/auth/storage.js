// All auth data lives in localStorage. No backend involved.
// NOTE: client-only demo. Passwords are salted + PBKDF2-hashed, but anyone who can
// write localStorage can still forge a session. This is NOT real security.
const USERS_KEY = "auth_users"; // { [email]: { name, email, salt, passwordHash } }
const SESSION_KEY = "auth_session"; // { name, email, token, expiresAt }
const REMEMBER_KEY = "auth_remembered_email";
const LOCK_KEY = "auth_lockout"; // { failures, until }
const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 30 * 1000;
const FAILURE_WINDOW_MS = 10 * 60 * 1000; // failures older than this are forgotten
const SALT_RE = /^[0-9a-f]{32}$/;
const DUMMY_SALT = "0".repeat(32);

const SESSION_MS = 60 * 60 * 1000; // 1 hour
const REMEMBER_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const PBKDF2_ITERATIONS = 150_000;

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

const read = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));

function readUsers() {
  const users = read(USERS_KEY, {});
  if (isPlainObject(users)) return users;
  localStorage.removeItem(USERS_KEY);
  return {};
}

const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const randomHex = (n) => toHex(crypto.getRandomValues(new Uint8Array(n)));

async function hash(password, saltHex) {
  if (!globalThis.crypto?.subtle) {
    throw new Error("Secure context required: open this app over HTTPS or on localhost.");
  }
  if (!SALT_RE.test(saltHex)) throw new Error("Invalid email or password.");
  const salt = Uint8Array.from(saltHex.match(/../g), (h) => parseInt(h, 16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: PBKDF2_ITERATIONS },
    key,
    256
  );
  return toHex(new Uint8Array(bits));
}

const normalize = (email) => email.trim().toLowerCase();

export async function registerUser({ name, email, password }) {
  const users = readUsers();
  const key = normalize(email);
  if (users[key]) throw new Error("An account with this email already exists.");
  const salt = randomHex(16);
  users[key] = { name: name.trim(), email: key, salt, passwordHash: await hash(password, salt) };
  write(USERS_KEY, users);
}

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Seconds left on the persisted login lockout (0 = not locked).
export function getLockRemaining() {
  const lock = read(LOCK_KEY, null);
  const until = isPlainObject(lock) && typeof lock.until === "number" ? lock.until : 0;
  return Math.max(Math.ceil((until - Date.now()) / 1000), 0);
}

function recordFailure() {
  const lock = read(LOCK_KEY, null);
  const now = Date.now();
  const fresh =
    isPlainObject(lock) &&
    typeof lock.failures === "number" &&
    typeof lock.lastFailureAt === "number" &&
    now - lock.lastFailureAt <= FAILURE_WINDOW_MS;
  const failures = (fresh ? lock.failures : 0) + 1;
  if (failures >= MAX_ATTEMPTS) write(LOCK_KEY, { failures: 0, until: now + LOCKOUT_MS });
  else write(LOCK_KEY, { failures, lastFailureAt: now, until: 0 });
}

export async function loginUser({ email, password, remember }) {
  const wait = getLockRemaining();
  if (wait > 0) throw new Error(`Too many attempts. Try again in ${wait}s.`);
  const user = readUsers()[normalize(email)];
  const known = isPlainObject(user) && typeof user.salt === "string" && SALT_RE.test(user.salt);
  // Always hash, even for unknown users, so timing doesn't reveal which emails exist.
  const computed = await hash(password, known ? user.salt : DUMMY_SALT);
  if (!known || !safeEqual(user.passwordHash, computed)) {
    recordFailure();
    throw new Error("Invalid email or password.");
  }
  localStorage.removeItem(LOCK_KEY);
  const session = {
    name: user.name,
    email: user.email,
    token: randomHex(16),
    expiresAt: Date.now() + (remember ? REMEMBER_MS : SESSION_MS),
  };
  write(SESSION_KEY, session);
  if (remember) localStorage.setItem(REMEMBER_KEY, user.email);
  else localStorage.removeItem(REMEMBER_KEY);
  return session;
}

export function getSession() {
  const s = read(SESSION_KEY, null);
  const valid =
    isPlainObject(s) &&
    typeof s.email === "string" &&
    s.email !== "" &&
    typeof s.expiresAt === "number" &&
    s.expiresAt > Date.now();
  if (!valid) {
    localStorage.removeItem(SESSION_KEY);
    return null;
  }
  return s;
}

export const clearSession = () => localStorage.removeItem(SESSION_KEY);
export const getRememberedEmail = () => localStorage.getItem(REMEMBER_KEY) || "";
export const SESSION_STORAGE_KEY = SESSION_KEY;
