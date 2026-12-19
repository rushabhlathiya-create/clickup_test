import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { clearSession, getSession, loginUser, registerUser } from "./storage.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(() => getSession());

  const login = useCallback(async (creds) => setSession(await loginUser(creds)), []);
  const logout = useCallback(() => {
    clearSession();
    setSession(null);
  }, []);

  const value = useMemo(
    () => ({ user: session, login, logout, register: registerUser }),
    [session, login, logout]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
