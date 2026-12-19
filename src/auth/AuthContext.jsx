import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { updateProfile } from "../data/gameDb.js";
import { SESSION_STORAGE_KEY, getSession, loginUser, logoutUser, registerUser, verifySession } from "./storage.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(() => getSession());

  const login = useCallback(async (creds) => setSession(await loginUser(creds)), []);
  const logout = useCallback(async () => {
    await logoutUser();
    setSession(null);
  }, []);

  // Saves a new display name on the server and mirrors it into the stored session.
  const rename = useCallback(async (name) => {
    const u = await updateProfile({ name });
    const s = getSession();
    if (s) {
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ ...s, name: u.name }));
      setSession(getSession());
    }
    return u;
  }, []);

  // Confirm a restored session is still valid on the server; server-side expiry logs out.
  useEffect(() => {
    if (getSession()) verifySession().catch(() => {});
    const onExpired = () => setSession(null);
    window.addEventListener("auth:expired", onExpired);
    return () => window.removeEventListener("auth:expired", onExpired);
  }, []);

  // Log out automatically when the session expires while the tab is open.
  useEffect(() => {
    if (!session) return;
    const id = setTimeout(() => setSession(getSession()), Math.max(session.expiresAt - Date.now(), 0));
    return () => clearTimeout(id);
  }, [session]);

  // Keep tabs in sync (login/logout elsewhere).
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === SESSION_STORAGE_KEY || e.key === null) setSession(getSession());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const value = useMemo(
    () => ({ user: session, login, logout, register: registerUser, rename }),
    [session, login, logout, rename]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
