import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { BrowserRouter, Routes, Route, NavLink, Navigate, useLocation, Link } from 'react-router-dom';
import { LayoutDashboard, Users, Globe, ShoppingCart, UserCheck, Package, CreditCard, BarChart3, Settings, Shield, FileText, LifeBuoy, LogOut, Search, Bell, Menu, Crown, ChevronDown, CalendarClock, Server, ShieldAlert } from 'lucide-react';
import { AuthProvider, useAuth } from './AuthContext';
import { get, post } from './api';
import { Spinner } from './components/ui';
import Login from './pages/Login';
// route-level code splitting: only the active page ships on first paint
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Clients = lazy(() => import('./pages/Clients'));
const Orders = lazy(() => import('./pages/Orders'));
const WebsitesPage = lazy(() => import('./pages/Generic').then(m => ({ default: m.WebsitesPage })));
const ProductsPage = lazy(() => import('./pages/Generic').then(m => ({ default: m.ProductsPage })));
const CustomersPage = lazy(() => import('./pages/Generic').then(m => ({ default: m.CustomersPage })));
const PaymentsPage = lazy(() => import('./pages/Generic').then(m => ({ default: m.PaymentsPage })));
const BookingsPage = lazy(() => import('./pages/Generic').then(m => ({ default: m.BookingsPage })));
const AnalyticsPage = lazy(() => import('./pages/More').then(m => ({ default: m.AnalyticsPage })));
const StaffPage = lazy(() => import('./pages/More').then(m => ({ default: m.StaffPage })));
const LogsPage = lazy(() => import('./pages/More').then(m => ({ default: m.LogsPage })));
const SettingsPage = lazy(() => import('./pages/More').then(m => ({ default: m.SettingsPage })));
const SupportPage = lazy(() => import('./pages/More').then(m => ({ default: m.SupportPage })));
const SystemPage = lazy(() => import('./pages/More').then(m => ({ default: m.SystemPage })));

function Layout() {
  const { user, client, logout, isMaster, can } = useAuth();
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null);
  const [notifs, setNotifs] = useState([]);
  const [showNotifs, setShowNotifs] = useState(false);
  const searchRef = useRef(null);

  const loadNotifs = () => { get('/api/notifications').then(setNotifs).catch(() => {}); };
  useEffect(loadNotifs, []);
  useEffect(() => { const t = setInterval(loadNotifs, 60000); return () => clearInterval(t); }, []); // keep badge fresh
  useEffect(() => {
    if (!q.trim()) { setResults(null); return; }
    const t = setTimeout(() => get(`/api/search?q=${encodeURIComponent(q)}`).then(setResults).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [q]);
  // close the search dropdown when navigating anywhere
  useEffect(() => { setResults(null); setQ(''); }, [loc.pathname]);
  // Ctrl + K focuses search (the kbd hint is real)
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
      if (e.key === 'Escape') { setResults(null); setShowNotifs(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const unread = notifs.filter(n => !n.is_read).length;
  const initials = (user?.name || 'V').split(' ').map(s => s[0]).join('').slice(0, 2).toUpperCase();

  const mods = client?.modules || [];
  const modOn = (m) => (isMaster ? true : mods.includes(m));

  const links = [
    { to: '/', icon: LayoutDashboard, label: 'Dashboard', show: true },
    { to: '/clients', icon: Users, label: 'Clients', show: isMaster },
    { to: '/websites', icon: Globe, label: 'Websites', show: true },
    { to: '/orders', icon: ShoppingCart, label: 'Orders', show: isMaster || (modOn('orders') && can('orders:view')) },
    { to: '/products', icon: Package, label: modOn('menu') && !modOn('products') ? 'Menu' : 'Products', show: isMaster || ((modOn('products') || modOn('menu')) && can('products:view')) },
    { to: '/customers', icon: UserCheck, label: 'Customers', show: isMaster || (modOn('customers') && can('customers:view')) },
    { to: '/payments', icon: CreditCard, label: 'Payments', show: isMaster || (modOn('payments') && can('payments:view')) },
    { to: '/bookings', icon: CalendarClock, label: 'Bookings', show: isMaster || (modOn('bookings') && can('bookings:view')) },
    { to: '/analytics', icon: BarChart3, label: 'Analytics', show: isMaster || (modOn('reports') && can('reports:view')) },
    { to: '/settings', icon: Settings, label: 'Settings', show: isMaster || modOn('settings') },
    { to: '/staff', icon: Shield, label: 'Staff & Roles', show: isMaster || user?.role === 'CLIENT_OWNER' },
    { to: '/logs', icon: FileText, label: 'Activity Logs', show: isMaster || can('logs:view') || user?.role === 'CLIENT_OWNER' },
    { to: '/system', icon: Server, label: 'System', show: user?.role === 'SUPER_ADMIN' || user?.role === 'VELCOR_STAFF' },
    { to: '/support', icon: LifeBuoy, label: 'Support', show: true },
  ];
  const current = links.find(l => l.to === loc.pathname);
  const denied = current && !current.show;

  const doLogout = async () => { await logout(); window.location.href = '/login'; };

  return (
    <div className="app">
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="brand"><div className="brand-mark">V</div><h1>VELCOR</h1><p>Build · Manage · Grow</p></div>
        <nav className="nav">
          {links.filter(l => l.show).map(l => (
            <NavLink key={l.to} to={l.to} end={l.to === '/'} className={({ isActive }) => isActive ? 'active' : ''} onClick={() => setOpen(false)}>
              <l.icon/> {l.label}
            </NavLink>
          ))}
        </nav>
        <div className="side-foot">
          <div className="admin-card">
            <div className="t"><Crown size={14}/> {isMaster ? 'VELCOR SUPER ADMIN' : 'CLIENT ADMIN'}{client ? ` · ${client.name}` : ''}</div>
            <p>Welcome back,<br/><b>{user?.name}</b> 👋<br/><span style={{ fontSize: 11, color: 'var(--muted)' }}>{user?.role}</span></p>
          </div>
          <button className="btn btn-block" onClick={doLogout}><LogOut size={15}/> Log Out</button>
        </div>
      </aside>

      {open && <div className="side-backdrop" onClick={() => setOpen(false)} aria-hidden="true"/>}
      <div className="main">
        <header className="topbar">
          <button className="icon-btn hamburger" onClick={() => setOpen(!open)} aria-label="Menu"><Menu size={18}/></button>
          <div className="search" style={{ position: 'relative' }}>
            <Search size={16}/>
            <input ref={searchRef} placeholder="Search anything… (Ctrl + K)" value={q} onChange={e => setQ(e.target.value)}/>
            <kbd>Ctrl + K</kbd>
            {results && (
              <div className="search-results">
                {results.clients?.map(c => <Link key={'c'+c.id} className="sr-item" to={`/clients?q=${encodeURIComponent(c.name)}`} onClick={() => { setQ(''); setResults(null); }}>👤 <b>{c.name}</b> <span style={{ color: 'var(--muted)' }}>{c.domain}</span></Link>)}
                {results.websites?.map(w => <Link key={'w'+w.id} className="sr-item" to="/websites" onClick={() => { setQ(''); setResults(null); }}>🌐 <b>{w.name}</b> <span style={{ color: 'var(--muted)' }}>{w.domain}</span></Link>)}
                {results.orders?.map(o => <Link key={'o'+o.id} className="sr-item" to={`/orders?q=${encodeURIComponent(o.ref)}`} onClick={() => { setQ(''); setResults(null); }}>🛒 <b>#{o.ref}</b> <span style={{ color: 'var(--muted)' }}>{o.customer_name}</span></Link>)}
                {results.products?.map(p => <Link key={'p'+p.id} className="sr-item" to={`/products?q=${encodeURIComponent(p.name)}`} onClick={() => { setQ(''); setResults(null); }}>📦 <b>{p.name}</b> <span style={{ color: 'var(--muted)' }}>{p.sku}</span></Link>)}
                {results.customers?.map(c => <Link key={'cu'+c.id} className="sr-item" to={`/customers?q=${encodeURIComponent(c.email)}`} onClick={() => { setQ(''); setResults(null); }}>👤 <b>{c.name}</b> <span style={{ color: 'var(--muted)' }}>{c.email}</span></Link>)}
                {(!results.clients?.length && !results.websites?.length && !results.orders?.length && !results.products?.length && !results.customers?.length) &&
                  <div className="sr-item" style={{ color: 'var(--muted)' }}>No results for “{q}”</div>}
              </div>
            )}
          </div>
          <div className="top-actions">
            <div style={{ position: 'relative' }}>
              <button className="icon-btn" onClick={() => { setShowNotifs(!showNotifs); loadNotifs(); }} aria-label="Notifications"><Bell size={17}/>{unread > 0 && <span className="badge-dot">{unread}</span>}</button>
              {showNotifs && (
                <div className="notif-drop">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 8px 8px' }}>
                    <b style={{ fontSize: 13 }}>Notifications</b>
                    <button className="link-arrow" onClick={async () => { await post('/api/notifications/read-all', {}); loadNotifs(); }}>Mark all read</button>
                  </div>
                  {notifs.length === 0 && <div className="notif-item" style={{ color: 'var(--muted)' }}>No notifications</div>}
                  {notifs.map(n => (
                    <div className="notif-item" key={n.id} style={{ opacity: n.is_read ? 0.55 : 1 }}>
                      <b>{n.title}</b><div style={{ color: 'var(--muted)', marginTop: 2 }}>{n.message}</div>
                      {!n.is_read && <button className="link-arrow" style={{ marginTop: 4 }} onClick={async () => { await post(`/api/notifications/${n.id}/read`, {}); loadNotifs(); }}>Mark read</button>}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="user-chip">
              <div className="avatar">{initials}</div>
              <div className="who"><div className="n">{user?.name}</div><div className="r">{user?.role === 'SUPER_ADMIN' ? 'Super Admin' : user?.role === 'CLIENT_OWNER' ? 'Owner' : user?.role}</div></div>
              <ChevronDown size={15} style={{ color: 'var(--muted)' }}/>
            </div>
          </div>
        </header>
        <main className="content">
          {denied ? (
            <div className="card" style={{ maxWidth: 520, margin: '60px auto', textAlign: 'center' }}>
              <ShieldAlert size={40} color="var(--red)" style={{ margin: '0 auto 12px' }}/>
              <h2 style={{ marginTop: 0 }}>Access denied</h2>
              <p style={{ color: 'var(--muted)', fontSize: 13.5 }}>Your role does not include this section. Contact your administrator if you believe this is an error.</p>
              <Link to="/" className="btn btn-gold">Back to Dashboard</Link>
            </div>
          ) : (
            <Suspense fallback={<div className="card"><Spinner label="Loading page…"/></div>}>
            <Routes>
              <Route path="/" element={<Dashboard/>}/>
              <Route path="/clients" element={<Clients/>}/>
              <Route path="/websites" element={<WebsitesPage/>}/>
              <Route path="/orders" element={<Orders/>}/>
              <Route path="/customers" element={<CustomersPage/>}/>
              <Route path="/products" element={<ProductsPage/>}/>
              <Route path="/payments" element={<PaymentsPage/>}/>
              <Route path="/bookings" element={<BookingsPage/>}/>
              <Route path="/analytics" element={<AnalyticsPage/>}/>
              <Route path="/settings" element={<SettingsPage/>}/>
              <Route path="/staff" element={<StaffPage/>}/>
              <Route path="/logs" element={<LogsPage/>}/>
              <Route path="/system" element={<SystemPage/>}/>
              <Route path="/support" element={<SupportPage/>}/>
              <Route path="*" element={<Navigate to="/" replace/>}/>
            </Routes>
            </Suspense>
          )}
        </main>
      </div>
    </div>
  );
}

function Guard({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="login-wrap"><div className="empty"><span className="spinner"/> Loading VELCOR…</div></div>;
  if (!user) return <Navigate to="/login" replace/>;
  return children;
}

// The login page is not part of the normal flow: in development the app
// auto sign-ins silently (see AuthContext), so an authenticated visit to
// /login bounces straight to the dashboard. The form remains only as a
// production/fallback path when no session exists.
function LoginRoute() {
  const { user, loading } = useAuth();
  if (loading) return <div className="login-wrap"><div className="empty"><span className="spinner"/> Loading VELCOR…</div></div>;
  if (user) return <Navigate to="/" replace/>;
  return <Login />;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginRoute/>}/>
          <Route path="/*" element={<Guard><Layout/></Guard>}/>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
