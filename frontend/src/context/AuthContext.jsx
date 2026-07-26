// Session state — first React Context in this codebase. Login state has to
// drive redirects/re-renders (unlike lib/theme.js's imperative DOM toggling),
// so a plain module doesn't fit here. The JWT itself lives in an HttpOnly
// cookie the browser manages; this context only tracks the current user,
// checked via GET /auth/me on load (the cookie, if valid, survives refresh).

import { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { api, setUnauthorizedHandler } from '../lib/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  // Set the moment a real login/signup succeeds, so a slow-to-resolve
  // initial session check can't overwrite it later with a stale result.
  const sessionEstablishedRef = useRef(false);

  useEffect(() => {
    let active = true;
    // The global 401 handler is registered only *after* this initial check
    // settles — not before. If a fast signup/login completes while this
    // request is still in flight, its (now-stale) 401 must not wipe out the
    // session that just got established: request() calls onUnauthorized()
    // for every 401 it sees, so registering early would let this one lone
    // pre-login check clear a real, freshly-set user.
    api
      .getMe()
      .then((u) => active && !sessionEstablishedRef.current && setUser(u))
      .catch(() => active && !sessionEstablishedRef.current && setUser(null))
      .finally(() => {
        if (!active) return;
        setLoading(false);
        setUnauthorizedHandler(() => setUser(null));
      });
    return () => {
      active = false;
      setUnauthorizedHandler(null);
    };
  }, []);

  const login = useCallback(async (username, password) => {
    const u = await api.login(username, password);
    sessionEstablishedRef.current = true;
    setUser(u);
    return u;
  }, []);

  const signup = useCallback(async (username, email, password) => {
    const u = await api.signup(username, email, password);
    sessionEstablishedRef.current = true;
    setUser(u);
    return u;
  }, []);

  const logout = useCallback(async () => {
    await api.logout();
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, signup, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}
