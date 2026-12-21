import { createContext, useContext, useEffect, useState } from 'react';
import { get, post } from './api';

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [client, setClient] = useState(null); // { id, name, modules } for client users
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    get('/api/auth/me')
      .then(d => { setUser(d.user); setClient(d.client || null); })
      .catch(async () => {
        // Development preview: the login page is removed — sign in silently
        // with the seeded admin account so the app opens at the dashboard.
        // Production builds (import.meta.env.DEV === false) keep normal login.
        if (import.meta.env.DEV) {
          try {
            const d = await post('/api/auth/login', { email: 'admin@velcor.com', password: 'Admin@123' });
            setUser(d.user);
            try { const m = await get('/api/auth/me'); setClient(m.client || null); } catch { setClient(null); }
            return;
          } catch { /* fall through to anonymous */ }
        }
        setUser(null);
        setClient(null);
      })
      .finally(() => setLoading(false));
  }, []);

  const login = async (email, password) => {
    const d = await post('/api/auth/login', { email, password });
    setUser(d.user);
    // refresh client context (modules) for client users
    try { const m = await get('/api/auth/me'); setClient(m.client || null); } catch { setClient(null); }
    return d.user;
  };
  const logout = async () => {
    try { await post('/api/auth/logout', {}); } catch {}
    setUser(null);
    setClient(null);
  };

  const isMaster = !!user && ['SUPER_ADMIN','VELCOR_STAFF'].includes(user.role);
  const isClientUser = !!user && ['CLIENT_OWNER','CLIENT_STAFF'].includes(user.role);
  const can = (perm) => {
    if (!user) return false;
    if (user.role === 'SUPER_ADMIN' || user.role === 'CLIENT_OWNER') return true;
    const perms = Array.isArray(user.permissions) ? user.permissions : [];
    return perms.includes('*') || perms.includes(perm);
  };

  return <Ctx.Provider value={{ user, client, loading, login, logout, isMaster, isClientUser, can, setUser }}>{children}</Ctx.Provider>;
}
