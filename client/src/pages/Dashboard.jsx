import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Users, Globe, ShoppingCart, BarChart3, TrendingUp, ArrowRight, Plus, Settings, FileText, ShoppingBag, Zap, Trophy, Activity, PieChart, ChevronDown, CalendarDays } from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart as RPie, Pie, Cell } from 'recharts';
import { get, fmtKSh, fmtK, fmtNum } from '../api';
import { useAuth } from '../AuthContext';

const CLIENT_ICONS = ['🧁','🍽️','✈️','🛒','📅','🏋️','💊','💇','🚚','🎓','🏠','☕'];
const CLIENT_COLORS = ['#7C3AED','#B45309','#2563EB','#059669','#1D4ED8','#DB2777','#0891B2','#9333EA','#475569','#65A30D','#92400E','#78716C'];

function Spark({ data, color='#E8C87A' }) {
  const pts = data.map((v,i) => `${(i/(data.length-1))*90},${26-(v/Math.max(...data))*22}`).join(' ');
  return <svg className="spark" width="90" height="30" viewBox="0 0 90 30"><polyline points={pts} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round"/></svg>;
}

export default function Dashboard() {
  const { user, isMaster } = useAuth();
  const [stats, setStats] = useState(null);
  const [err, setErr] = useState('');
  const [range, setRange] = useState('30');

  useEffect(() => { get('/api/dashboard/stats').then(setStats).catch(e => setErr(e.message)); }, []);

  if (err) return <div className="card"><div className="empty">⚠️ {err}</div></div>;
  if (!stats) return <div className="card"><div className="empty"><span className="spinner"/> Loading dashboard…</div></div>;

  const revSeries = stats.series.map(s => s.revenue);
  const visSeries = stats.series.map(s => s.visitors);
  const donutTotal = stats.dist.reduce((a,b)=>a+b.value,0) || 1;
  const COLORS = ['#E8C87A','#6B7280','#374151'];

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>Dashboard</h2>
          <div className="sub"><span className="gold-rule"/> Welcome to VELCOR Admin System{isMaster ? '' : ` — ${user?.name}`}</div>
        </div>
        <div className="date-pill"><CalendarDays size={15}/> Dec 18, 2026 – Dec 25, 2026
          <select value={range} onChange={e=>setRange(e.target.value)} aria-label="Range">
            <option value="7">Last 7 Days</option><option value="30">Last 30 Days</option><option value="90">Last 90 Days</option>
          </select>
        </div>
      </div>

      <div className="grid-stats">
        <div className="stat-card">
          <div className="stat-ico"><Users size={24}/></div>
          <div><div className="num">{stats.clients}</div><div className="lbl">Total Clients</div><div className="delta">↑ +1 this week</div></div>
          <Spark data={[4,5,4,6,5,7,6,8,7,9,8,10]}/>
        </div>
        <div className="stat-card">
          <div className="stat-ico"><Globe size={24}/></div>
          <div><div className="num">{stats.websites}</div><div className="lbl">Active Websites</div><div className="delta">↑ 100% online</div></div>
          <Spark data={[3,4,5,4,6,5,7,6,8,7,9,10]}/>
        </div>
        <div className="stat-card">
          <div className="stat-ico"><ShoppingCart size={24}/></div>
          <div><div className="num">{fmtKSh(stats.revenue)}</div><div className="lbl">Total Revenue</div><div className="delta">↑ +18.5%</div></div>
          <Spark data={[5,4,6,5,7,6,8,7,9,8,10,11]}/>
        </div>
        <div className="stat-card">
          <div className="stat-ico"><BarChart3 size={24}/></div>
          <div><div className="num">{fmtK(stats.visitors)}</div><div className="lbl">Total Visitors</div><div className="delta">↑ +12.3%</div></div>
          <Spark data={[4,5,6,5,6,7,6,8,7,9,10,11]}/>
        </div>
      </div>

      <div className="grid-main">
        <div className="card">
          <div className="card-head">
            <h3><TrendingUp size={17}/> System Overview</h3>
            <div style={{display:'flex',gap:14,alignItems:'center'}}>
              <div className="legend"><span><i style={{background:'#E8C87A'}}/>Revenue</span><span><i style={{background:'#6B7280'}}/>Visitors</span></div>
              <select className="pill-select" value={range} onChange={e=>setRange(e.target.value)}><option value="7">Last 7 Days</option><option value="30">Last 30 Days</option><option value="90">Last 90 Days</option></select>
            </div>
          </div>
          <div style={{height:240}}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={stats.series.slice(-Number(range))}>
                <defs>
                  <linearGradient id="gRev" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#E8C87A" stopOpacity={0.35}/><stop offset="100%" stopColor="#E8C87A" stopOpacity={0}/></linearGradient>
                  <linearGradient id="gVis" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#9CA3AF" stopOpacity={0.25}/><stop offset="100%" stopColor="#9CA3AF" stopOpacity={0}/></linearGradient>
                </defs>
                <XAxis dataKey="date" tick={{fill:'#9A958A',fontSize:11}} axisLine={{stroke:'#26262C'}} tickLine={false}/>
                <YAxis tick={{fill:'#9A958A',fontSize:11}} axisLine={false} tickLine={false} tickFormatter={(v)=> (v/1000)+'k'}/>
                <Tooltip contentStyle={{background:'#1C1C21',border:'1px solid #26262C',borderRadius:10,fontSize:12}} formatter={(v,n)=>[fmtKSh(v), n]}/>
                <Area type="monotone" dataKey="revenue" stroke="#E8C87A" strokeWidth={2.5} fill="url(#gRev)" dot={false}/>
                <Area type="monotone" dataKey="visitors" stroke="#9CA3AF" strokeWidth={2} fill="url(#gVis)" dot={false}/>
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <div className="card-head"><h3><Users size={17}/> Client Management</h3><Link className="link-arrow" to="/clients">View All <ArrowRight size={14}/></Link></div>
          {stats.recentClients.map((c,i)=>(
            <div className="client-row" key={c.id}>
              <div className="client-ico" style={{background:CLIENT_COLORS[i%CLIENT_COLORS.length]+'33'}}>{CLIENT_ICONS[i%CLIENT_ICONS.length]}</div>
              <div><div className="nm">{c.name}</div><div className="dm">{c.domain}</div></div>
              <span className={`status-pill ${c.status.toLowerCase()}`}>{c.status}</span>
            </div>
          ))}
        </div>

        <div className="card">
          <div className="card-head"><h3><Zap size={17}/> Quick Actions</h3></div>
          <Link className="quick-btn gold" to="/clients"><Plus size={16}/> Add New Client</Link>
          <Link className="quick-btn" to="/websites"><Globe size={16}/> Register Website</Link>
          <Link className="quick-btn" to="/orders"><ShoppingBag size={16}/> View All Orders</Link>
          <Link className="quick-btn" to="/settings"><Settings size={16}/> System Settings</Link>
          <Link className="quick-btn" to="/logs"><FileText size={16}/> Check Logs</Link>
        </div>
      </div>

      <div className="grid-bottom">
        <div className="card">
          <div className="card-head"><h3><Activity size={17}/> Recent Activity</h3><Link className="link-arrow" to="/logs">View All <ArrowRight size={14}/></Link></div>
          {stats.recent.map((r,i)=>(
            <div className="activity-row" key={r.id}>
              <div className="activity-ico">{r.action.includes('LOGIN')?<Users size={14}/>:r.action.includes('ORDER')?<ShoppingCart size={14}/>:r.action.includes('PAYMENT')?<BarChart3 size={14}/>:<Settings size={14}/>}</div>
              <div className="tx">{r.details || r.action}</div>
              <div className="tm">{r.created_at}</div>
            </div>
          ))}
        </div>

        <div className="card">
          <div className="card-head"><h3><PieChart size={17}/> Client Distribution</h3></div>
          <div style={{display:'flex',gap:16,alignItems:'center'}}>
            <div style={{width:130,height:130,position:'relative',flexShrink:0}}>
              <ResponsiveContainer width="100%" height="100%">
                <RPie><Pie data={stats.dist} dataKey="value" innerRadius={42} outerRadius={62} paddingAngle={3} stroke="none">
                  {stats.dist.map((_,i)=><Cell key={i} fill={COLORS[i]}/>)}
                </Pie></RPie>
              </ResponsiveContainer>
              <div style={{position:'absolute',inset:0,display:'grid',placeItems:'center',textAlign:'center'}}><div><div style={{fontSize:22,fontWeight:800}}>{donutTotal}</div><div style={{fontSize:11,color:'var(--muted)'}}>Clients</div></div></div>
            </div>
            <div style={{flex:1}}>
              {stats.dist.map((d,i)=>(
                <div key={d.name} style={{display:'flex',alignItems:'center',gap:8,padding:'7px 0',fontSize:13}}>
                  <i style={{width:9,height:9,borderRadius:'50%',background:COLORS[i],display:'inline-block'}}/>
                  <span style={{flex:1}}>{d.name}</span><b>{d.value} ({Math.round(d.value/donutTotal*100)}%)</b>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-head"><h3><Trophy size={17}/> Top Performing Websites</h3><Link className="link-arrow" to="/websites">View All <ArrowRight size={14}/></Link></div>
          {stats.topWebsites.map((w,i)=>(
            <div className="top-row" key={w.id}>
              <div className="client-ico" style={{background:CLIENT_COLORS[i%CLIENT_COLORS.length]+'33'}}>{CLIENT_ICONS[i%CLIENT_ICONS.length]}</div>
              <div className="nm" style={{fontWeight:700,fontSize:13.5}}>{w.name}</div>
              <div className="vis">{fmtK(w.visitors)} visits</div>
              <div className="gr">↑ +{w.growth}%</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
