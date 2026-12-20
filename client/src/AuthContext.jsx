import { createContext, useContext, useEffect, useState } from 'react';
import { get, post } from './api';

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    get('/api/auth/me').then(d => setUser(d.user)).catch(() => setUser(null)).finally(() => setLoading(false));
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
