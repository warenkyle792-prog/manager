import { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, NavLink, Navigate, useNavigate, Link } from 'react-router-dom';
import { LayoutDashboard, Users, Globe, ShoppingCart, UserCheck, Package, CreditCard, BarChart3, Settings, Shield, FileText, LifeBuoy, LogOut, Search, Bell, Menu, Crown, ChevronDown } from 'lucide-react';
import { AuthProvider, useAuth } from './AuthContext';
import { get, post } from './api';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Clients from './pages/Clients';
import Orders from './pages/Orders';
import { WebsitesPage, ProductsPage, CustomersPage, PaymentsPage } from './pages/Generic';
import { AnalyticsPage, StaffPage, LogsPage, SettingsPage, SupportPage } from './pages/More';

function Layout() {
  const { user, logout, isMaster } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null);
  const [notifs, setNotifs] = useState([]);
  const [showNotifs, setShowNotifs] = useState(false);

  const loadNotifs = () => get('/api/notifications').then(setNotifs).catch(()=>{});
  useEffect(loadNotifs, []);
  useEffect(() => {
    if (!q.trim()) { setResults(null); return; }
    const t = setTimeout(() => get(`/api/search?q=${encodeURIComponent(q)}`).then(setResults).catch(()=>{}), 300);
    return () => clearTimeout(t);
  }, [q]);

  const unread = notifs.filter(n=>!n.is_read).length;
  const doLogout = async () => { await logout(); nav('/login'); };
  const initials = (user?.name||'V').split(' ').map(s=>s[0]).join('').slice(0,2).toUpperCase();

  const links = [
    { to:'/', icon:LayoutDashboard, label:'Dashboard' },
    ...(isMaster ? [{ to:'/clients', icon:Users, label:'Clients' }] : []),
    { to:'/websites', icon:Globe, label:'Websites' },
    { to:'/orders', icon:ShoppingCart, label:'Orders' },
    { to:'/customers', icon:UserCheck, label:'Customers' },
    { to:'/products', icon:Package, label:'Products' },
    { to:'/payments', icon:CreditCard, label:'Payments' },
    { to:'/analytics', icon:BarChart3, label:'Analytics' },
    { to:'/settings', icon:Settings, label:'Settings' },
    { to:'/staff', icon:Shield, label:'Staff & Roles' },
    { to:'/logs', icon:FileText, label:'Activity Logs' },
    { to:'/support', icon:LifeBuoy, label:'Support' },
  ];

  return (
    <div className="app">
      <aside className={`sidebar ${open?'open':''}`}>
        <div className="brand"><div className="brand-mark">V</div><h1>VELCOR</h1><p>Build · Manage · Grow</p></div>
        <nav className="nav">
          {links.map(l=>(
            <NavLink key={l.to} to={l.to} end={l.to==='/' } className={({isActive})=>isActive?'active':''} onClick={()=>setOpen(false)}>
              <l.icon/> {l.label}
            </NavLink>
          ))}
        </nav>
        <div className="side-foot">
          <div className="admin-card">
            <div className="t"><Crown size={14}/> {isMaster?'VELCOR SUPER ADMIN':'CLIENT ADMIN'}</div>
            <p>Welcome back,<br/><b>{user?.name}</b> 👋<br/><span style={{fontSize:11,color:'var(--muted)'}}>{user?.role}</span></p>
          </div>
          <button className="btn btn-block" onClick={doLogout}><LogOut size={15}/> Log Out</button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <button className="icon-btn hamburger" onClick={()=>setOpen(!open)} aria-label="Menu"><Menu size={18}/></button>
          <div className="search" style={{position:'relative'}}>
            <Search size={16}/>
            <input placeholder="Search anything…" value={q} onChange={e=>setQ(e.target.value)} onFocus={()=>q&&setResults(results)}/>
            <kbd>Ctrl + K</kbd>
            {results && (
              <div className="search-results">
                {results.clients?.map(c=><Link key={'c'+c.id} className="sr-item" to="/clients" onClick={()=>{setQ('');setResults(null);}}>👤 <b>{c.name}</b> <span style={{color:'var(--muted)'}}>{c.domain}</span></Link>)}
                {results.websites?.map(w=><Link key={'w'+w.id} className="sr-item" to="/websites" onClick={()=>{setQ('');setResults(null);}}>🌐 <b>{w.name}</b> <span style={{color:'var(--muted)'}}>{w.domain}</span></Link>)}
                {results.orders?.map(o=><Link key={'o'+o.id} className="sr-item" to="/orders" onClick={()=>{setQ('');setResults(null);}}>🛒 <b>#{o.ref}</b> <span style={{color:'var(--muted)'}}>{o.customer_name}</span></Link>)}
                {(!results.clients?.length && !results.websites?.length && !results.orders?.length) && <div className="sr-item" style={{color:'var(--muted)'}}>No results for “{q}”</div>}
              </div>
            )}
          </div>
          <div className="top-actions">
            <div style={{position:'relative'}}>
              <button className="icon-btn" onClick={()=>{setShowNotifs(!showNotifs);loadNotifs();}} aria-label="Notifications"><Bell size={17}/>{unread>0&&<span className="badge-dot">{unread}</span>}</button>
              {showNotifs && (
                <div className="notif-drop">
                  <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',padding:'4px 8px 8px'}}><b style={{fontSize:13}}>Notifications</b>
                    <button className="link-arrow" onClick={async()=>{await post('/api/notifications/read-all',{});loadNotifs();}}>Mark all read</button></div>
                  {notifs.length===0 && <div className="notif-item" style={{color:'var(--muted)'}}>No notifications</div>}
                  {notifs.map(n=>(
                    <div className="notif-item" key={n.id} style={{opacity:n.is_read?0.55:1}}>
                      <b>{n.title}</b><div style={{color:'var(--muted)',marginTop:2}}>{n.message}</div>
                      {!n.is_read && <button className="link-arrow" style={{marginTop:4}} onClick={async()=>{await post(`/api/notifications/${n.id}/read`,{});loadNotifs();}}>Mark read</button>}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="user-chip">
              <div className="avatar">{initials}</div>
              <div className="who"><div className="n">{user?.name}</div><div className="r">{user?.role==='SUPER_ADMIN'?'Super Admin':user?.role}</div></div>
              <ChevronDown size={15} style={{color:'var(--muted)'}}/>
            </div>
          </div>
        </header>
        <main className="content">
          <Routes>
            <Route path="/" element={<Dashboard/>}/>
            <Route path="/clients" element={<Clients/>}/>
            <Route path="/websites" element={<WebsitesPage/>}/>
            <Route path="/orders" element={<Orders/>}/>
            <Route path="/customers" element={<CustomersPage/>}/>
            <Route path="/products" element={<ProductsPage/>}/>
            <Route path="/payments" element={<PaymentsPage/>}/>
            <Route path="/analytics" element={<AnalyticsPage/>}/>
            <Route path="/settings" element={<SettingsPage/>}/>
            <Route path="/staff" element={<StaffPage/>}/>
            <Route path="/logs" element={<LogsPage/>}/>
            <Route path="/support" element={<SupportPage/>}/>
            <Route path="*" element={<Navigate to="/" replace/>}/>
          </Routes>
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

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login/>}/>
          <Route path="/*" element={<Guard><Layout/></Guard>}/>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
