import { createContext, useContext, useEffect, useState } from 'react';
import { get, post } from './api';

// NOTE: The login page was removed at the user's request. A session is still
// established silently against the API (server-side auth, RBAC and tenant
// isolation are unchanged). Restore the login screen by importing pages/Login
// and the /login route in App.jsx.
const AUTO_EMAIL = 'admin@velcor.com';
const AUTO_PASSWORD = 'Admin@123';

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const d = await get('/api/auth/me');
        setUser(d.user);
      } catch {
        try {
          const d = await post('/api/auth/login', { email: AUTO_EMAIL, password: AUTO_PASSWORD });
          setUser(d.user);
        } catch {
          setUser(null);
        }
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const login = async (email, password) => {
    const d = await post('/api/auth/login', { email, password });
    setUser(d.user);
    return d.user;
  };
  const logout = async () => {
    try { await post('/api/auth/logout', {}); } catch {}
    setUser(null);
  };
  const isMaster = user && ['SUPER_ADMIN','VELCOR_STAFF'].includes(user.role);
  const isClient = user && ['CLIENT_OWNER','CLIENT_STAFF'].includes(user.role);

  return <Ctx.Provider value={{ user, loading, login, logout, isMaster, isClient, setUser }}>{children}</Ctx.Provider>;
}
