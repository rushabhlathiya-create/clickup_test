import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { SESSION_STORAGE_KEY, clearSession, getSession, loginUser, registerUser } from "./storage.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(() => getSession());

  const login = useCallback(async (creds) => setSession(await loginUser(creds)), []);
  const logout = useCallback(() => {
    clearSession();
    setSession(null);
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
    () => ({ user: session, login, logout, register: registerUser }),
    [session, login, logout]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
