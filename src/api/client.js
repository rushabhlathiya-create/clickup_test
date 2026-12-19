// Thin fetch wrapper for the Node/MySQL backend. Sends the session token and
// turns error responses into Error objects (with .status and .retryAfter).
export const SESSION_KEY = "auth_session"; // { name, email, token, expiresAt }

export function readSession() {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY));
    return s && typeof s.token === "string" && typeof s.expiresAt === "number" && s.expiresAt > Date.now() ? s : null;
  } catch {
    return null;
  }
}

export async function api(path, { method = "GET", body, keepalive = false } = {}) {
  const headers = {};
  const token = readSession()?.token;
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers, keepalive, signal: AbortSignal.timeout(10_000), body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw Object.assign(new Error("Cannot reach the server. Check your connection and try again."), { status: 0 });
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token) {
      // Session was revoked/expired server-side: drop it so the UI returns to login.
      localStorage.removeItem(SESSION_KEY);
      window.dispatchEvent(new Event("auth:expired"));
    }
    throw Object.assign(new Error(data.error || `Request failed (${res.status}).`), {
      status: res.status,
      retryAfter: data.details?.retryAfter,
    });
  }
  return data;
}
