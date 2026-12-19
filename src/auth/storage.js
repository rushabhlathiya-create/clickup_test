// All auth data lives in localStorage. No backend involved.
// NOTE: this is a client-only demo; passwords are hashed but this is NOT real security.
const USERS_KEY = "auth_users"; // { [email]: { name, email, passwordHash } }
const SESSION_KEY = "auth_session"; // { name, email, token, expiresAt }
const REMEMBER_KEY = "auth_remembered_email";

const SESSION_MS = 60 * 60 * 1000; // 1 hour
const REMEMBER_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const read = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
};
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));

async function hash(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

const normalize = (email) => email.trim().toLowerCase();

export async function registerUser({ name, email, password }) {
  const users = read(USERS_KEY, {});
  const key = normalize(email);
  if (users[key]) throw new Error("An account with this email already exists.");
  users[key] = { name: name.trim(), email: key, passwordHash: await hash(password) };
  write(USERS_KEY, users);
}

export async function loginUser({ email, password, remember }) {
  const user = read(USERS_KEY, {})[normalize(email)];
  if (!user || user.passwordHash !== (await hash(password))) {
    throw new Error("Invalid email or password.");
  }
  const session = {
    name: user.name,
    email: user.email,
    token: crypto.randomUUID(),
    expiresAt: Date.now() + (remember ? REMEMBER_MS : SESSION_MS),
  };
  write(SESSION_KEY, session);
  if (remember) localStorage.setItem(REMEMBER_KEY, user.email);
  else localStorage.removeItem(REMEMBER_KEY);
  return session;
}

export function getSession() {
  const session = read(SESSION_KEY, null);
  if (!session || session.expiresAt < Date.now()) {
    localStorage.removeItem(SESSION_KEY);
    return null;
  }
  return session;
}

export const clearSession = () => localStorage.removeItem(SESSION_KEY);
export const getRememberedEmail = () => localStorage.getItem(REMEMBER_KEY) || "";
