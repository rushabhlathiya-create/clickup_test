// Auth talks to the backend (MySQL-backed users + sessions). Only the session token
// and the "remember me" email are kept in localStorage.
import { SESSION_KEY, api, readSession } from "../api/client.js";

const REMEMBER_KEY = "auth_remembered_email";

export const registerUser = ({ name, email, password }) =>
  api("/auth/register", { method: "POST", body: { name, email, password } });

export async function loginUser({ email, password, remember }) {
  const session = await api("/auth/login", { method: "POST", body: { email, password, remember: Boolean(remember) } });
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  if (remember) localStorage.setItem(REMEMBER_KEY, session.email);
  else localStorage.removeItem(REMEMBER_KEY);
  return session;
}

export const getSession = () => {
  const s = readSession();
  if (!s) localStorage.removeItem(SESSION_KEY);
  return s;
};

export async function logoutUser() {
  try {
    await api("/auth/logout", { method: "POST" });
  } catch {
    // Already expired or offline: clearing the local session is what matters.
  }
  localStorage.removeItem(SESSION_KEY);
}

// Confirms the stored session is still valid server-side.
export const verifySession = () => api("/auth/me");

export const getRememberedEmail = () => localStorage.getItem(REMEMBER_KEY) || "";
export const SESSION_STORAGE_KEY = SESSION_KEY;
