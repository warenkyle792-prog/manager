import { useEffect, useState } from 'react';
import { Plus, X, Shield, FileText, Settings as SettingsIcon, BarChart3 } from 'lucide-react';
import { get, post, put, del, fmtKSh } from '../api';
import { useAuth } from '../AuthContext';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, BarChart, Bar } from 'recharts';

export function AnalyticsPage() {
  const [stats, setStats] = useState(null);
  const [err, setErr] = useState('');
  useEffect(()=>{ get('/api/dashboard/stats').then(setStats).catch(e=>setErr(e.message)); },[]);
  if (err) return <div className="card"><div className="empty">{err}</div></div>;
  if (!stats) return <div className="card"><div className="empty"><span className="spinner"/> Loading analytics…</div></div>;
  return (
    <div>
      <div className="page-head"><div><h2>Analytics</h2><div className="sub"><span className="gold-rule"/> System-wide performance</div></div></div>
      <div className="kpi-row">
        <div className="kpi"><div className="v">{fmtKSh(stats.revenue)}</div><div className="l">Revenue</div></div>
        <div className="kpi"><div className="v">{stats.orders}</div><div className="l">Orders</div></div>
        <div className="kpi"><div className="v">{stats.customers}</div><div className="l">Customers</div></div>
        <div className="kpi"><div className="v">{fmtKSh(stats.payments)}</div><div className="l">Payments collected</div></div>
      </div>
      <div className="card" style={{marginBottom:16}}>
        <div className="card-head"><h3><BarChart3 size={17}/> Revenue trend (25 days)</h3></div>
        <div style={{height:260}}><ResponsiveContainer width="100%" height="100%">
          <AreaChart data={stats.series}><defs><linearGradient id="ga" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#E8C87A" stopOpacity={0.35}/><stop offset="100%" stopColor="#E8C87A" stopOpacity={0}/></linearGradient></defs>
          <XAxis dataKey="date" tick={{fill:'#9A958A',fontSize:11}} axisLine={{stroke:'#26262C'}} tickLine={false}/>
          <YAxis tick={{fill:'#9A958A',fontSize:11}} axisLine={false} tickLine={false} tickFormatter={v=>(v/1000)+'k'}/>
          <Tooltip contentStyle={{background:'#1C1C21',border:'1px solid #26262C',borderRadius:10,fontSize:12}} formatter={v=>fmtKSh(v)}/>
          <Area type="monotone" dataKey="revenue" stroke="#E8C87A" strokeWidth={2.5} fill="url(#ga)"/>
          </AreaChart></ResponsiveContainer></div>
      </div>
      <div className="card">
        <div className="card-head"><h3>Orders by status</h3></div>
        <div style={{height:220}}><ResponsiveContainer width="100%" height="100%">
          <BarChart data={stats.orderStats}><XAxis dataKey="status" tick={{fill:'#9A958A',fontSize:12}} axisLine={{stroke:'#26262C'}} tickLine={false}/>
          <YAxis tick={{fill:'#9A958A',fontSize:11}} axisLine={false} tickLine={false}/>
          <Tooltip contentStyle={{background:'#1C1C21',border:'1px solid #26262C',borderRadius:10,fontSize:12}}/>
          <Bar dataKey="c" fill="#E8C87A" radius={[6,6,0,0]}/></BarChart></ResponsiveContainer></div>
      </div>
    </div>
  );
}

export function StaffPage() {
  const { user, isMaster } = useAuth();
  const [rows, setRows] = useState([]);
  const [clients, setClients] = useState([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ email:'', password:'', name:'', role: isMaster?'VELCOR_STAFF':'CLIENT_STAFF', client_id:'', permissions:[] });
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const load = () => { get('/api/staff').then(setRows).catch(e=>setErr(e.message)); get('/api/clients').then(setClients).catch(()=>{}); };
  useEffect(load, []);
  useEffect(()=>{ if(toast){ const t=setTimeout(()=>setToast(''),3000); return ()=>clearTimeout(t);} },[toast]);
  const save = async (e) => { e.preventDefault(); setErr(''); try { await post('/api/staff', { ...form, client_id: form.client_id?Number(form.client_id):undefined }); setOpen(false); setToast('Staff account created'); load(); } catch(ex){ setErr(ex.message); } };
  const toggleActive = async (u) => { try { await put(`/api/staff/${u.id}`, { is_active: !u.is_active }); load(); } catch(e){ setErr(e.message); } };

  return (
    <div>
      <div className="page-head"><div><h2>Staff & Roles</h2><div className="sub"><span className="gold-rule"/> {isMaster?'Manage VELCOR and client accounts':'Manage your team accounts'}</div></div>
        <button className="btn btn-gold" onClick={()=>setOpen(true)}><Plus size={16}/> Add Staff</button></div>
      {err && <div className="card" style={{marginBottom:12,borderColor:'#7F1D1D'}}>{err}</div>}
      <div className="table-wrap"><table>
        <thead><tr><th>User</th><th>Role</th><th>Client</th><th>Status</th><th>Last login</th><th>Actions</th></tr></thead>
        <tbody>
          {rows.map(u=>(
            <tr key={u.id}><td><b>{u.name}</b><div style={{fontSize:11,color:'var(--muted)'}}>{u.email}</div></td>
              <td><span className="status-pill processing">{u.role}</span></td>
              <td>{u.client_id ? (clients.find(c=>c.id===u.client_id)?.name || `#${u.client_id}`) : 'VELCOR (Master)'}</td>
              <td>{u.is_active ? <span className="status-pill">Active</span> : <span className="status-pill suspended">Disabled</span>}</td>
              <td style={{fontSize:12,color:'var(--muted)'}}>{u.last_login||'—'}</td>
              <td>{u.id!==user.id && <button className="btn btn-sm" onClick={()=>toggleActive(u)}>{u.is_active?'Disable':'Enable'}</button>}</td></tr>
          ))}
          {rows.length===0 && <tr><td colSpan={6}><div className="empty">No staff accounts.</div></td></tr>}
        </tbody>
      </table></div>
      {open && <div className="modal-back" onClick={()=>setOpen(false)}><div className="modal" onClick={e=>e.stopPropagation()}>
        <div style={{display:'flex',justifyContent:'space-between'}}><h3>Add Staff Account</h3><button className="btn btn-sm" onClick={()=>setOpen(false)}><X size={15}/></button></div>
        {err && <div style={{color:'#FCA5A5',marginBottom:10}}>{err}</div>}
        <form onSubmit={save}><div className="form-grid">
          <div className="field"><label>Full name *</label><input className="input" required value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></div>
          <div className="field"><label>Email *</label><input className="input" required type="email" value={form.email} onChange={e=>setForm({...form,email:e.target.value})}/></div>
          <div className="field"><label>Password (min 8) *</label><input className="input" required type="password" value={form.password} onChange={e=>setForm({...form,password:e.target.value})}/></div>
          {isMaster && <><div className="field"><label>Role</label><select className="input" value={form.role} onChange={e=>setForm({...form,role:e.target.value})}><option>VELCOR_STAFF</option><option>SUPER_ADMIN</option><option>CLIENT_OWNER</option><option>CLIENT_STAFF</option></select></div>
          <div className="field"><label>Client (for client roles)</label><select className="input" value={form.client_id} onChange={e=>setForm({...form,client_id:e.target.value})}><option value="">— Master / none —</option>{clients.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></div></>}
        </div><div style={{display:'flex',gap:10,justifyContent:'flex-end',marginTop:16}}><button type="button" className="btn" onClick={()=>setOpen(false)}>Cancel</button><button className="btn btn-gold">Create Account</button></div></form>
      </div></div>}
      {toast && <div className="toast">✅ {toast}</div>}
    </div>
  );
}

export function LogsPage() {
  const [rows, setRows] = useState([]);
  const [err, setErr] = useState('');
  useEffect(()=>{ get('/api/logs').then(setRows).catch(e=>setErr(e.message)); },[]);
  if (err) return <div className="card"><div className="empty">{err}</div></div>;
  return (
    <div>
      <div className="page-head"><div><h2>Activity Logs</h2><div className="sub"><span className="gold-rule"/> Full audit trail — every action is recorded</div></div></div>
      <div className="table-wrap"><table>
        <thead><tr><th>ID</th><th>User</th><th>Action</th><th>Details</th><th>IP</th><th>Time</th></tr></thead>
        <tbody>
          {rows.map(r=>(
            <tr key={r.id}><td>#{r.id}</td><td>{r.user_name||'System'}</td><td><span className="status-pill processing">{r.action}</span></td><td style={{fontSize:12.5}}>{r.details}</td><td style={{fontSize:12,color:'var(--muted)'}}>{r.ip||'—'}</td><td style={{fontSize:12,color:'var(--muted)'}}>{r.created_at}</td></tr>
          ))}
          {rows.length===0 && <tr><td colSpan={6}><div className="empty">No log entries yet.</div></td></tr>}
        </tbody>
      </table></div>
    </div>
  );
}

export function SettingsPage() {
  const { isMaster, user } = useAuth();
  const [s, setS] = useState({ system_name:'', support_email:'', maintenance_mode:'off', session_hours:'8' });
  const [pw, setPw] = useState({ current:'', next:'' });
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  useEffect(()=>{ get('/api/settings').then(setS).catch(()=>{}); },[]);
  useEffect(()=>{ if(toast){ const t=setTimeout(()=>setToast(''),3000); return ()=>clearTimeout(t);} },[toast]);
  const save = async (e) => { e.preventDefault(); setErr(''); try { await put('/api/settings', s); setToast('Settings saved'); } catch(ex){ setErr(ex.message); } };
  const changePw = async (e) => { e.preventDefault(); setErr(''); try { await post('/api/auth/change-password', pw); setPw({current:'',next:''}); setToast('Password changed'); } catch(ex){ setErr(ex.message); } };

  return (
    <div>
      <div className="page-head"><div><h2>Settings</h2><div className="sub"><span className="gold-rule"/> System & account configuration</div></div></div>
      {err && <div className="card" style={{marginBottom:12,borderColor:'#7F1D1D'}}>{err}</div>}
      {isMaster && (
        <div className="card" style={{marginBottom:16}}>
          <div className="card-head"><h3><SettingsIcon size={17}/> System Settings</h3></div>
          <form onSubmit={save}><div className="form-grid">
            <div className="field"><label>System name</label><input className="input" value={s.system_name} onChange={e=>setS({...s,system_name:e.target.value})}/></div>
            <div className="field"><label>Support email</label><input className="input" value={s.support_email} onChange={e=>setS({...s,support_email:e.target.value})}/></div>
            <div className="field"><label>Maintenance mode</label><select className="input" value={s.maintenance_mode} onChange={e=>setS({...s,maintenance_mode:e.target.value})}><option value="off">Off</option><option value="on">On</option></select></div>
            <div className="field"><label>Session hours</label><input className="input" type="number" value={s.session_hours} onChange={e=>setS({...s,session_hours:e.target.value})}/></div>
          </div><div style={{marginTop:14}}><button className="btn btn-gold">Save Settings</button></div></form>
        </div>
      )}
      <div className="card">
        <div className="card-head"><h3><Shield size={17}/> Change Password</h3></div>
        <p style={{color:'var(--muted)',fontSize:12.5,marginTop:0}}>Signed in as {user?.name} ({user?.role})</p>
        <form onSubmit={changePw}><div className="form-grid">
          <div className="field"><label>Current password</label><input className="input" type="password" required value={pw.current} onChange={e=>setPw({...pw,current:e.target.value})}/></div>
          <div className="field"><label>New password (min 8)</label><input className="input" type="password" required value={pw.next} onChange={e=>setPw({...pw,next:e.target.value})}/></div>
        </div><div style={{marginTop:14}}><button className="btn btn-gold">Update Password</button></div></form>
      </div>
      {toast && <div className="toast">✅ {toast}</div>}
    </div>
  );
}

export function SupportPage() {
  return (
    <div>
      <div className="page-head"><div><h2>Support</h2><div className="sub"><span className="gold-rule"/> VELCOR support & system info</div></div></div>
      <div className="card" style={{marginBottom:16}}>
        <h3 style={{marginTop:0}}>Need help?</h3>
        <p style={{color:'var(--muted)',lineHeight:1.7}}>VELCOR Support — <b style={{color:'var(--text)'}}>support@velcor.com</b> · Nairobi, Kenya<br/>
        For account issues, password recovery, or client onboarding, contact the VELCOR team. Master admins can suspend/reactivate clients and manage staff from the dashboard.</p>
      </div>
      <div className="card">
        <h3 style={{marginTop:0}}>Security & architecture</h3>
        <ul style={{color:'var(--muted)',lineHeight:1.9,fontSize:13}}>
          <li>Role-based access: SUPER_ADMIN · VELCOR_STAFF · CLIENT_OWNER · CLIENT_STAFF</li>
          <li>Strict tenant isolation — clients can only see their own records (server-enforced)</li>
          <li>bcrypt password hashing, JWT httpOnly sessions, login lockout, CSRF protection</li>
          <li>Full audit logging of every action</li>
          <li>PostgreSQL-ready schema (SQLite in dev, parameterized queries throughout)</li>
        </ul>
      </div>
    </div>
  );
}
