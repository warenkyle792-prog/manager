import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Users, Globe, ShoppingCart, BarChart3, TrendingUp, ArrowRight, Plus, Settings, FileText, ShoppingBag, Zap, Trophy, Activity, PieChart, CalendarDays, HeartPulse, ArrowUpRight } from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart as RPie, Pie, Cell } from 'recharts';
import { get, fmtKSh, fmtK } from '../api';
import { useAuth } from '../AuthContext';
import { Avatar, Spinner, ErrorBox } from '../components/ui';

const AVATAR_COLORS = ['#4A4438','#5C5548','#6B6152','#3A3A40','#7A6E5A','#8A7D63','#2E2E33','#6B5D45','#57514A','#45413A','#6E6355','#3F3B34'];

function Spark({ data, color = '#E3D5BC' }) {
  if (!data.length || Math.max(...data) === 0) return <svg className="spark" width="90" height="30"/>;
  const max = Math.max(...data);
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * 90},${26 - (v / max) * 22}`).join(' ');
  return <svg className="spark" width="90" height="30" viewBox="0 0 90 30"><polyline points={pts} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round"/></svg>;
}

export default function Dashboard() {
  const { user, isMaster, client } = useAuth();
  const [stats, setStats] = useState(null);
  const [err, setErr] = useState('');
  const [range, setRange] = useState('30');

  const load = () => { setErr(''); get(`/api/dashboard/stats?days=${range}`).then(setStats).catch(e => setErr(e.message)); };
  useEffect(load, [range]);

  if (err) return <ErrorBox message={err} onRetry={load}/>;
  if (!stats) return <div className="card"><Spinner label="Loading dashboard…"/></div>;

  const revSeries = stats.series.map(s => s.revenue);
  const ordSeries = stats.series.map(s => s.orders);
  const donutTotal = stats.dist.reduce((a, b) => a + b.value, 0) || 1;
  const COLORS = ['#E3D5BC', '#7D7057', '#45413A'];
  const clientLabel = isMaster ? '' : ` — ${client?.name || user?.name}`;

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>Dashboard</h2>
          <div className="sub"><span className="gold-rule"/> Welcome to VELCOR Admin System{clientLabel}</div>
        </div>
        <div className="date-pill">
          <CalendarDays size={15}/> Last {range} days
          <select value={range} onChange={e => setRange(e.target.value)} aria-label="Range">
            <option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option>
          </select>
          <span className="health-chip" title="Platform health"><HeartPulse size={13}/> {stats.health?.db === 'ok' ? 'Healthy' : 'Check'} · {stats.health?.uptime_hours}h</span>
        </div>
      </div>

      <div className="grid-stats">
        <div className="stat-card">
          <div className="stat-ico"><Users size={24}/></div>
          <div><div className="num">{stats.clients}</div><div className="lbl">Total Clients</div>
            <div className="delta">↑ {stats.growth?.week ?? 0} this week · {stats.growth?.month ?? 0} / 30d</div></div>
          <Spark data={revSeries}/>
        </div>
        <div className="stat-card">
          <div className="stat-ico"><Globe size={24}/></div>
          <div><div className="num">{stats.websitesOnline ?? stats.websites}</div><div className="lbl">Active Websites</div>
            <div className="delta">{stats.websites} total · {stats.websitesSuspended ?? 0} suspended</div></div>
          <Spark data={ordSeries}/>
        </div>
        <div className="stat-card">
          <div className="stat-ico"><ShoppingCart size={24}/></div>
          <div><div className="num">{fmtKSh(stats.revenue)}</div><div className="lbl">Total Revenue</div>
            <div className="delta">From {stats.orders} orders (excl. cancelled)</div></div>
          <Spark data={revSeries}/>
        </div>
        <div className="stat-card">
          <div className="stat-ico"><BarChart3 size={24}/></div>
          <div><div className="num">{stats.orders}</div><div className="lbl">Total Orders</div>
            <div className="delta">{fmtK(stats.visitors)} site visitors</div></div>
          <Spark data={ordSeries}/>
        </div>
      </div>

      <div className="grid-main">
        <div className="card">
          <div className="card-head">
            <h3><TrendingUp size={17}/> System Overview</h3>
            <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
              <div className="legend"><span><i style={{ background: '#E3D5BC' }}/>Revenue</span><span><i style={{ background: '#7D7057' }}/>Orders</span></div>
            </div>
          </div>
          <div style={{ height: 240 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={stats.series}>
                <defs>
                  <linearGradient id="gRev" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#E3D5BC" stopOpacity={0.35}/><stop offset="100%" stopColor="#E3D5BC" stopOpacity={0}/></linearGradient>
                  <linearGradient id="gOrd" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#9A958A" stopOpacity={0.25}/><stop offset="100%" stopColor="#9A958A" stopOpacity={0}/></linearGradient>
                </defs>
                <XAxis dataKey="date" tick={{ fill: '#9A958A', fontSize: 11 }} axisLine={{ stroke: '#26262C' }} tickLine={false}/>
                <YAxis yAxisId="r" tick={{ fill: '#9A958A', fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={v => (v >= 1000 ? (v / 1000) + 'k' : v)}/>
                <YAxis yAxisId="o" orientation="right" tick={{ fill: '#9A958A', fontSize: 11 }} axisLine={false} tickLine={false}/>
                <Tooltip contentStyle={{ background: '#1C1C21', border: '1px solid #26262C', borderRadius: 10, fontSize: 12 }}
                  formatter={(v, n) => [n === 'revenue' ? fmtKSh(v) : v + ' orders', n]}/>
                <Area yAxisId="r" type="monotone" dataKey="revenue" stroke="#E3D5BC" strokeWidth={2.5} fill="url(#gRev)" dot={false}/>
                <Area yAxisId="o" type="monotone" dataKey="orders" stroke="#9A958A" strokeWidth={2} fill="url(#gOrd)" dot={false}/>
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 6 }}>Real daily totals from the orders table over the last {stats.days || range} days — no synthetic data.</div>
        </div>

        <div className="card">
          <div className="card-head"><h3><Users size={17}/> Client Management</h3><Link className="link-arrow" to="/clients">View All <ArrowRight size={14}/></Link></div>
          {stats.recentClients.map((c, i) => (
            <div className="client-row" key={c.id}>
              <Avatar name={c.name} color={AVATAR_COLORS[i % AVATAR_COLORS.length]}/>
              <div><div className="nm">{c.name}</div><div className="dm">{c.domain}</div></div>
              <span className={`status-pill ${String(c.status).toLowerCase()}`}>{c.status}</span>
            </div>
          ))}
        </div>

        <div className="card">
          <div className="card-head"><h3><Zap size={17}/> Quick Actions</h3></div>
          {isMaster && <Link className="quick-btn gold" to="/clients"><Plus size={16}/> Add New Client</Link>}
          <Link className="quick-btn" to="/websites"><Globe size={16}/> Register Website</Link>
          <Link className="quick-btn" to="/orders"><ShoppingBag size={16}/> View All Orders</Link>
          <Link className="quick-btn" to="/analytics"><BarChart3 size={16}/> Reports & Export</Link>
          {isMaster && <Link className="quick-btn" to="/system"><Settings size={16}/> System Settings</Link>}
          <Link className="quick-btn" to="/logs"><FileText size={16}/> Check Logs</Link>
        </div>
      </div>

      <div className="grid-bottom">
        <div className="card">
          <div className="card-head"><h3><Activity size={17}/> Recent Activity</h3><Link className="link-arrow" to="/logs">View All <ArrowRight size={14}/></Link></div>
          {stats.recent.map(r => (
            <div className="activity-row" key={r.id}>
              <div className="activity-ico">{String(r.action).includes('LOGIN') ? <Users size={14}/> : String(r.action).includes('ORDER') ? <ShoppingCart size={14}/> : String(r.action).includes('PAYMENT') ? <BarChart3 size={14}/> : <Settings size={14}/>}</div>
              <div className="tx"><b style={{ fontSize: 11.5, color: 'var(--muted)' }}>{r.action}</b> {r.details}</div>
              <div className="tm">{r.created_at}</div>
            </div>
          ))}
          {stats.recent.length === 0 && <div className="empty">No activity yet.</div>}
        </div>

        <div className="card">
          <div className="card-head"><h3><PieChart size={17}/> Client Distribution</h3></div>
          <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
            <div style={{ width: 130, height: 130, position: 'relative', flexShrink: 0 }}>
              <ResponsiveContainer width="100%" height="100%">
                <RPie><Pie data={stats.dist} dataKey="value" innerRadius={42} outerRadius={62} paddingAngle={3} stroke="none">
                  {stats.dist.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]}/>)}
                </Pie></RPie>
              </ResponsiveContainer>
              <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center' }}>
                <div><div style={{ fontSize: 22, fontWeight: 800 }}>{donutTotal}</div><div style={{ fontSize: 11, color: 'var(--muted)' }}>Clients</div></div>
              </div>
            </div>
            <div style={{ flex: 1 }}>
              {stats.dist.map((d, i) => (
                <div key={d.name} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 0', fontSize: 13 }}>
                  <i style={{ width: 9, height: 9, borderRadius: '50%', background: COLORS[i % COLORS.length], display: 'inline-block' }}/>
                  <span style={{ flex: 1 }}>{d.name}</span><b>{d.value} ({Math.round(d.value / donutTotal * 100)}%)</b>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-head"><h3><Trophy size={17}/> Top Performing Websites</h3><Link className="link-arrow" to="/websites">View All <ArrowRight size={14}/></Link></div>
          {stats.topWebsites.map((w, i) => (
            <div className="top-row" key={w.id}>
              <Avatar name={w.name} color={AVATAR_COLORS[i % AVATAR_COLORS.length]}/>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>{w.name}</div>
                <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{fmtK(w.visitors)} visits</div>
              </div>
              <div className="gr" style={{ color: w.growth >= 0 ? 'var(--green)' : 'var(--red)' }}>
                {w.growth >= 0 ? '↑' : '↓'} {Math.abs(w.growth)}% <ArrowUpRight size={12} style={{ verticalAlign: -2 }}/>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
