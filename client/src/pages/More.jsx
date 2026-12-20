import { useEffect, useState } from 'react';
import { Plus, X, Shield, FileText, Settings as SettingsIcon, BarChart3, Download, Activity, Server, ShieldAlert, Bug, Gauge, KeyRound } from 'lucide-react';
import { get, post, put, del, fmtKSh, fmtNum } from '../api';
import { useAuth } from '../AuthContext';
import { Spinner, Empty, StatusPill, ConfirmDialog, Toast, Tabs, ErrorBox } from '../components/ui';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, BarChart, Bar, PieChart as RPie, Pie, Cell } from 'recharts';

// ---------------- ANALYTICS & REPORTS ----------------
const BEIGE = '#E3D5BC';
export function AnalyticsPage() {
  const { can } = useAuth();
  const [tab, setTab] = useState('sales');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [exporting, setExporting] = useState(false);

  const range = () => { const p = new URLSearchParams(); if (from) p.set('from', from); if (to) p.set('to', to); return p.toString(); };
  const load = () => {
    setErr(''); setData(null);
    get(`/api/analytics/${tab}?${range()}`).then(setData).catch(e => setErr(e.message));
  };
  useEffect(load, [tab, from, to]);

  const exportCsv = async () => {
    setExporting(true);
    try {
      const res = await fetch(`/api/analytics/export?report=${tab}&${range()}`, { credentials: 'include' });
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `velcor-${tab}-${new Date().toISOString().slice(0,10)}.csv`;
      a.click(); URL.revokeObjectURL(url);
    } catch (e) { setErr(e.message); } finally { setExporting(false); }
  };

  const COLORS = [BEIGE, '#7D7057', '#45413A', '#9A958A', '#5C5548', '#6B6152'];

  return (
    <div>
      <div className="page-head">
        <div><h2>Analytics & Reports</h2><div className="sub"><span className="gold-rule"/> Real aggregates from the database — sales, orders, customers, products</div></div>
        <button className="btn btn-gold" onClick={exportCsv} disabled={exporting || !can('reports:view')}>
          <Download size={15}/> {exporting ? 'Exporting…' : 'Export CSV'}
        </button>
      </div>

      <div className="toolbar" style={{ marginBottom: 14 }}>
        <label style={{ fontSize: 12.5, color: 'var(--muted)' }}>From</label>
        <input className="input" type="date" value={from} onChange={e => setFrom(e.target.value)}/>
        <label style={{ fontSize: 12.5, color: 'var(--muted)' }}>To</label>
        <input className="input" type="date" value={to} onChange={e => setTo(e.target.value)}/>
        {(from || to) && <button className="btn btn-sm" onClick={() => { setFrom(''); setTo(''); }}>Clear</button>}
      </div>

      <Tabs tabs={[{ id: 'sales', label: 'Sales' }, { id: 'orders', label: 'Orders' }, { id: 'customers', label: 'Customers' }, { id: 'products', label: 'Product performance' }]}
        value={tab} onChange={setTab}/>

      {err && <ErrorBox message={err} onRetry={load}/>}
      {!data && !err && <div className="card"><Spinner label="Loading report…"/></div>}

      {data && tab === 'sales' && data.totals && (
        <>
          <div className="kpi-row" style={{ marginBottom: 14 }}>
            <div className="kpi"><div className="v">{fmtKSh(data.totals.revenue)}</div><div className="l">Revenue (excl. cancelled)</div></div>
            <div className="kpi"><div className="v">{data.totals.orders}</div><div className="l">Orders</div></div>
            <div className="kpi"><div className="v">{fmtKSh(data.totals.avg_order)}</div><div className="l">Average order value</div></div>
            <div className="kpi"><div className="v">{(data.rows || []).length}</div><div className="l">Active days</div></div>
          </div>
          <div className="card">
            <div className="card-head"><h3><BarChart3 size={17}/> Daily revenue</h3></div>
            <div style={{ height: 280 }}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.rows || []}>
                  <defs><linearGradient id="ga" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={BEIGE} stopOpacity={0.35}/><stop offset="100%" stopColor={BEIGE} stopOpacity={0}/></linearGradient></defs>
                  <XAxis dataKey="date" tick={{ fill: '#9A958A', fontSize: 11 }} axisLine={{ stroke: '#26262C' }} tickLine={false}/>
                  <YAxis tick={{ fill: '#9A958A', fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={v => (v >= 1000 ? (v/1000)+'k' : v)}/>
                  <Tooltip contentStyle={{ background: '#1C1C21', border: '1px solid #26262C', borderRadius: 10, fontSize: 12 }} formatter={v => fmtKSh(v)}/>
                  <Area type="monotone" dataKey="revenue" stroke={BEIGE} strokeWidth={2.5} fill="url(#ga)"/>
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      )}

      {data && tab === 'orders' && data.byStatus && (
        <div className="grid-main" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <div className="card">
            <div className="card-head"><h3>By status</h3></div>
            <div style={{ height: 240 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.byStatus}>
                  <XAxis dataKey="status" tick={{ fill: '#9A958A', fontSize: 10 }} axisLine={{ stroke: '#26262C' }} tickLine={false} interval={0} angle={-18} textAnchor="end" height={60}/>
                  <YAxis tick={{ fill: '#9A958A', fontSize: 11 }} axisLine={false} tickLine={false}/>
                  <Tooltip contentStyle={{ background: '#1C1C21', border: '1px solid #26262C', borderRadius: 10, fontSize: 12 }}/>
                  <Bar dataKey="count" fill={BEIGE} radius={[6,6,0,0]}/>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
          <div className="card">
            <div className="card-head"><h3>By fulfilment</h3></div>
            <div style={{ height: 240, display: 'grid', placeItems: 'center' }}>
              <ResponsiveContainer width="100%" height="100%">
                <RPie>
                  <Pie data={data.byFulfillment.map(r => ({ name: r.fulfillment, value: r.count }))} dataKey="value" innerRadius={50} outerRadius={80} paddingAngle={3} stroke="none">
                    {data.byFulfillment.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]}/>)}
                  </Pie>
                  <Tooltip contentStyle={{ background: '#1C1C21', border: '1px solid #26262C', borderRadius: 10, fontSize: 12 }}/>
                </RPie>
              </ResponsiveContainer>
            </div>
            <div style={{ display: 'flex', gap: 16, justifyContent: 'center', fontSize: 13 }}>
              {data.byFulfillment.map((r, i) => <span key={r.fulfillment}><i style={{ display: 'inline-block', width: 9, height: 9, borderRadius: '50%', background: COLORS[i % COLORS.length], marginRight: 6 }}/>{r.fulfillment}: <b>{r.count}</b></span>)}
            </div>
          </div>
        </div>
      )}

      {data && tab === 'customers' && Array.isArray(data) && (
        <div className="table-wrap"><table>
          <thead><tr><th>Customer</th><th>Email</th><th>Real orders</th><th>Lifetime value</th></tr></thead>
          <tbody>{data.map((c, i) => (
            <tr key={i}><td><b>{c.name}</b></td><td>{c.email}</td><td>{c.real_orders}</td><td>{fmtKSh(c.lifetime)}</td></tr>
          ))}</tbody>
        </table>{data.length === 0 && <Empty message="No customer data for this range."/>}</div>
      )}

      {data && tab === 'products' && Array.isArray(data) && (
        <div className="table-wrap"><table>
          <thead><tr><th>Product</th><th>SKU</th><th>Price</th><th>Stock</th><th>Sold</th><th>Revenue</th><th>Available</th></tr></thead>
          <tbody>{data.map((p, i) => (
            <tr key={i}><td><b>{p.name}</b></td><td>{p.sku}</td><td>{fmtKSh(p.price)}</td><td>{p.stock}</td><td>{p.sold}</td><td>{fmtKSh(p.revenue)}</td>
              <td>{p.available ? <StatusPill value="Active"/> : <StatusPill value="Cancelled"/>}</td></tr>
          ))}</tbody>
        </table>{data.length === 0 && <Empty message="No product data."/>}</div>
      )}
    </div>
  );
}

// ---------------- STAFF & ROLES ----------------
export function StaffPage() {
  const { user, isMaster } = useAuth();
  const [rows, setRows] = useState([]);
  const [clients, setClients] = useState([]);
  const [catalog, setCatalog] = useState({ roles: [], permissions: [] });
  const [open, setOpen] = useState(false);
  const [editPerms, setEditPerms] = useState(null); // user being permission-edited
  const [form, setForm] = useState({ email: '', password: '', name: '', role: isMaster ? 'VELCOR_STAFF' : 'CLIENT_STAFF', client_id: '', permissions: [] });
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [loading, setLoading] = useState(true);

  const load = () => {
    get('/api/staff').then(setRows).catch(e => setErr(e.message)).finally(() => setLoading(false));
    get('/api/roles').then(setCatalog).catch(() => {});
    if (isMaster) get('/api/clients').then(setClients).catch(() => {});
  };
  useEffect(load, []);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(''), 3000); return () => clearTimeout(t); } }, [toast]);

  const save = async (e) => {
    e.preventDefault(); setErr('');
    try {
      const payload = { ...form };
      if (payload.client_id) payload.client_id = Number(payload.client_id);
      await post('/api/staff', payload);
      setOpen(false); setToast('Staff account created'); load();
    } catch (ex) { setErr(ex.message); }
  };
  const savePerms = async () => {
    try {
      await put(`/api/staff/${editPerms.id}`, { permissions: editPerms.permissions });
      setToast('Permissions updated'); setEditPerms(null); load();
    } catch (e) { setErr(e.message); }
  };
  const toggleActive = async (u) => {
    try { await put(`/api/staff/${u.id}`, { is_active: !u.is_active }); setToast(u.is_active ? 'Account disabled' : 'Account enabled'); load(); }
    catch (e) { setErr(e.message); }
  };
  const remove = async () => {
    try { await del(`/api/staff/${confirm.id}`); setToast('Account deleted'); } catch (e) { setErr(e.message); }
    setConfirm(null); load();
  };

  return (
    <div>
      <div className="page-head">
        <div><h2>Staff & Roles</h2><div className="sub"><span className="gold-rule"/> {isMaster ? 'Manage VELCOR and client accounts' : 'Manage your team accounts'} · every permission is enforced by the API</div></div>
        <button className="btn btn-gold" onClick={() => setOpen(true)}><Plus size={16}/> Add Staff</button>
      </div>
      {err && <div className="card" style={{ marginBottom: 12, borderColor: '#5B1F24', color: '#FCA5A5' }}>{err}</div>}
      <div className="table-wrap">{loading ? <Spinner/> : <table>
        <thead><tr><th>User</th><th>Role</th><th>Client</th><th>Permissions</th><th>Status</th><th>Last login</th><th>Actions</th></tr></thead>
        <tbody>
          {rows.map(u => (
            <tr key={u.id}>
              <td><b>{u.name}</b><div style={{ fontSize: 11, color: 'var(--muted)' }}>{u.email}</div></td>
              <td><span className="status-pill processing">{u.role}</span></td>
              <td>{u.client_id ? (clients.find(c => c.id === u.client_id)?.name || `#${u.client_id}`) : 'VELCOR (Master)'}</td>
              <td style={{ fontSize: 11.5, color: 'var(--muted)', maxWidth: 220 }}>
                {u.role === 'SUPER_ADMIN' || u.role === 'CLIENT_OWNER' ? 'Full (*)' :
                  u.permissions.length ? u.permissions.join(', ') : 'none'}
              </td>
              <td>{u.is_active ? <StatusPill value="Active"/> : <StatusPill value="Suspended"/>}</td>
              <td style={{ fontSize: 12, color: 'var(--muted)' }}>{u.last_login || '—'}</td>
              <td><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {u.id !== user.id && <button className="btn btn-sm" onClick={() => setEditPerms({ ...u, permissions: [...u.permissions] })}><Shield size={13}/> Perms</button>}
                {u.id !== user.id && <button className="btn btn-sm" onClick={() => toggleActive(u)}>{u.is_active ? 'Disable' : 'Enable'}</button>}
                {u.id !== user.id && <button className="btn btn-sm btn-danger" onClick={() => setConfirm(u)}><X size={13}/></button>}
              </div></td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={7}><Empty message="No staff accounts."/></td></tr>}
        </tbody>
      </table>}</div>

      {open && (
        <div className="modal-back" onClick={() => setOpen(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><h3>Add Staff Account</h3><button className="btn btn-sm" onClick={() => setOpen(false)}><X size={15}/></button></div>
            <form onSubmit={save}>
              <div className="form-grid">
                <div className="field"><label>Full name *</label><input className="input" required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}/></div>
                <div className="field"><label>Email *</label><input className="input" required type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })}/></div>
                <div className="field"><label>Password (min 8) *</label><input className="input" required type="password" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })}/></div>
                <div className="field"><label>Role</label>
                  <select className="input" value={form.role} onChange={e => setForm({ ...form, role: e.target.value })}>
                    {catalog.roles.filter(r => isMaster ? r.role !== 'SUPER_ADMIN' || rows.length === 0 : r.client).map(r => <option key={r.role} value={r.role}>{r.label}</option>)}
                  </select>
                </div>
                {isMaster && form.role.startsWith('CLIENT') && (
                  <div className="field full"><label>Client *</label>
                    <select className="input" required value={form.client_id} onChange={e => setForm({ ...form, client_id: e.target.value })}>
                      <option value="">Select client…</option>{clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </div>
                )}
                {form.role !== 'SUPER_ADMIN' && form.role !== 'CLIENT_OWNER' && (
                  <div className="field full"><label>Permissions</label>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)', marginBottom: 6 }}>Every permission is enforced by the API on each request.</div>
                    <div className="checks">{catalog.permissions.map(p => (
                      <label className="check" key={p}>
                        <input type="checkbox" checked={form.permissions.includes(p)}
                          onChange={e => setForm({ ...form, permissions: e.target.checked ? [...form.permissions, p] : form.permissions.filter(x => x !== p) })}/>
                        {p}
                      </label>
                    ))}</div>
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16 }}>
                <button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button>
                <button className="btn btn-gold">Create Account</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editPerms && (
        <div className="modal-back" onClick={() => setEditPerms(null)}>
          <div className="modal" style={{ maxWidth: 560 }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><h3>Permissions — {editPerms.name}</h3><button className="btn btn-sm" onClick={() => setEditPerms(null)}><X size={15}/></button></div>
            <p style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 0 }}>Role: <b>{editPerms.role}</b>. These are checked by the backend on every request — hiding UI alone is never relied upon.</p>
            <div className="checks">{catalog.permissions.map(p => (
              <label className="check" key={p}>
                <input type="checkbox" checked={editPerms.permissions.includes(p)}
                  onChange={e => setEditPerms({ ...editPerms, permissions: e.target.checked ? [...editPerms.permissions, p] : editPerms.permissions.filter(x => x !== p) })}/>
                {p}
              </label>
            ))}</div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16 }}>
              <button className="btn" onClick={() => setEditPerms(null)}>Cancel</button>
              <button className="btn btn-gold" onClick={savePerms}>Save Permissions</button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog open={!!confirm} title="Delete account?" message={`${confirm?.name} (${confirm?.email}) will lose access immediately.`}
        confirmLabel="Delete" onCancel={() => setConfirm(null)} onConfirm={remove}/>
      <Toast message={toast}/>
    </div>
  );
}

// ---------------- ACTIVITY LOGS ----------------
export function LogsPage() {
  const [rows, setRows] = useState([]);
  const [action, setAction] = useState('');
  const [err, setErr] = useState('');
  const load = () => { get(`/api/logs${action ? `?action=${encodeURIComponent(action)}` : ''}`).then(setRows).catch(e => setErr(e.message)); };
  useEffect(load, [action]);
  if (err) return <ErrorBox message={err} onRetry={load}/>;
  const actions = [...new Set(rows.map(r => r.action))];
  return (
    <div>
      <div className="page-head"><div><h2>Activity Logs</h2><div className="sub"><span className="gold-rule"/> Full audit trail — every action is recorded server-side</div></div></div>
      <div className="toolbar">
        <select className="input" value={action} onChange={e => setAction(e.target.value)}>
          <option value="">All actions</option>{actions.map(a => <option key={a}>{a}</option>)}
        </select>
        <div className="spacer"/><span style={{ color: 'var(--muted)', fontSize: 12.5 }}>{rows.length} entries</span>
      </div>
      <div className="table-wrap">
        {!rows.length ? <Empty message="No log entries."/> : (
          <table>
            <thead><tr><th>ID</th><th>User</th><th>Action</th><th>Details</th><th>IP</th><th>Time</th></tr></thead>
            <tbody>{rows.map(r => (
              <tr key={r.id}><td>#{r.id}</td><td>{r.user_name || 'System'}</td>
                <td><span className="status-pill processing">{r.action}</span></td>
                <td style={{ fontSize: 12.5 }}>{r.details}</td>
                <td style={{ fontSize: 12, color: 'var(--muted)' }}>{r.ip || '—'}</td>
                <td style={{ fontSize: 12, color: 'var(--muted)' }}>{r.created_at}</td></tr>
            ))}</tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// ---------------- SYSTEM (settings, health, security, API, errors) ----------------
function HealthTab({ health }) {
  if (!health) return <div className="card"><Spinner/></div>;
  return (
    <>
      <div className="kpi-row" style={{ marginBottom: 14 }}>
        <div className="kpi"><div className="v" style={{ color: health.db === 'ok' ? 'var(--green)' : 'var(--red)' }}>{health.db}</div><div className="l">Database ({health.engine})</div></div>
        <div className="kpi"><div className="v">{health.uptime_seconds}s</div><div className="l">API uptime</div></div>
        <div className="kpi"><div className="v">{health.migrations.length}</div><div className="l">Migrations applied</div></div>
        <div className="kpi"><div className="v">{health.maintenance_mode}</div><div className="l">Maintenance mode</div></div>
        <div className="kpi"><div className="v">{health.payment_gateway}</div><div className="l">Payment gateway</div></div>
      </div>
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="card-head"><h3><Server size={17}/> Table row counts</h3></div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(200px,1fr))', gap: 8 }}>
          {Object.entries(health.counts).map(([t, c]) => (
            <div key={t} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 10px', background: '#141417', border: '1px solid var(--line)', borderRadius: 8, fontSize: 12.5 }}>
              <span style={{ color: 'var(--muted)' }}>{t}</span><b>{fmtNum(c)}</b>
            </div>
          ))}
        </div>
      </div>
      <div className="card">
        <div className="card-head"><h3><Activity size={17}/> Migration history</h3></div>
        {health.migrations.map(m => (
          <div key={m.name} style={{ display: 'flex', gap: 12, padding: '7px 0', borderBottom: '1px solid #1F1F24', fontSize: 13 }}>
            <b>{m.name}</b><StatusPill value="Active"/><span style={{ color: 'var(--muted)', marginLeft: 'auto' }}>{m.applied_at}</span>
          </div>
        ))}
        <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 8 }}>Data path: {health.path}</div>
      </div>
    </>
  );
}

function SecurityTab({ security }) {
  if (!security) return <Spinner/>;
  if (!security.length) return <Empty message="No security events recorded."/>;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>Event</th><th>User</th><th>Details</th><th>IP</th><th>Time</th></tr></thead>
        <tbody>
          {security.map(s => (
            <tr key={s.id}>
              <td><span className={'status-pill ' + (s.action.includes('FAILED') || s.action.includes('DELETED') || s.action.includes('SUSPENDED') ? 'suspended' : 'processing')}>{s.action}</span></td>
              <td>{s.user_name || 'Unknown'}{s.client_id ? <div style={{ fontSize: 11, color: 'var(--muted)' }}>client #{s.client_id}</div> : null}</td>
              <td style={{ fontSize: 12.5 }}>{s.details}</td>
              <td style={{ fontSize: 12, color: 'var(--muted)' }}>{s.ip}</td>
              <td style={{ fontSize: 12, color: 'var(--muted)' }}>{s.created_at}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ApiTab({ metrics }) {
  if (!metrics) return <Spinner/>;
  return (
    <>
      <div className="kpi-row" style={{ marginBottom: 14 }}>
        <div className="kpi"><div className="v">{fmtNum(metrics.totals.calls)}</div><div className="l">Calls (24h)</div></div>
        <div className="kpi"><div className="v">{metrics.totals.avg_ms || 0}ms</div><div className="l">Avg response</div></div>
        <div className="kpi"><div className="v" style={{ color: metrics.totals.errors4xx ? 'var(--gold)' : 'var(--green)' }}>{metrics.totals.errors4xx}</div><div className="l">4xx (24h)</div></div>
        <div className="kpi"><div className="v" style={{ color: metrics.totals.errors5xx ? 'var(--red)' : 'var(--green)' }}>{metrics.totals.errors5xx}</div><div className="l">5xx (24h)</div></div>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Method</th><th>Route</th><th>Calls</th><th>Avg ms</th><th>Max ms</th></tr></thead>
          <tbody>
            {metrics.byRoute.map((r, i) => (
              <tr key={i}><td><span className="status-pill processing">{r.method}</span></td><td><code>/api{r.path}</code></td>
                <td>{r.calls}</td><td>{r.avg_ms}</td><td>{r.max_ms}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function ErrorsTab({ errors }) {
  if (!errors) return <Spinner/>;
  if (!errors.length) return <Empty message="No errors logged."/>;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>ID</th><th>Message</th><th>Path</th><th>Method</th><th>Time</th></tr></thead>
        <tbody>
          {errors.map(e => (
            <tr key={e.id}><td>#{e.id}</td><td style={{ color: '#FCA5A5', fontSize: 12.5 }}>{e.message}</td>
              <td><code>{e.path}</code></td><td>{e.method}</td><td style={{ fontSize: 12, color: 'var(--muted)' }}>{e.created_at}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SettingsTab({ settings, onChange, onSave }) {
  if (!settings) return <Spinner/>;
  return (
    <div className="card" style={{ maxWidth: 640 }}>
      <div className="card-head"><h3><SettingsIcon size={17}/> System Settings</h3></div>
      <form onSubmit={onSave}>
        <div className="form-grid">
          <div className="field"><label>System name</label><input className="input" value={settings.system_name} onChange={e => onChange({ ...settings, system_name: e.target.value })}/></div>
          <div className="field"><label>Support email</label><input className="input" value={settings.support_email} onChange={e => onChange({ ...settings, support_email: e.target.value })}/></div>
          <div className="field"><label>Maintenance mode</label>
            <select className="input" value={settings.maintenance_mode} onChange={e => onChange({ ...settings, maintenance_mode: e.target.value })}><option value="off">Off</option><option value="on">On</option></select>
          </div>
          <div className="field"><label>Session hours</label><input className="input" type="number" min="1" max="72" value={settings.session_hours} onChange={e => onChange({ ...settings, session_hours: e.target.value })}/></div>
          <div className="field full"><label>Payment gateway</label>
            <select className="input" value={settings.payment_gateway} onChange={e => onChange({ ...settings, payment_gateway: e.target.value })}>
              <option value="disabled">Disabled (manual records only)</option>
              <option value="mpesa">M-Pesa (requires credentials)</option>
              <option value="stripe">Stripe (requires credentials)</option>
            </select>
            <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4 }}>
              Gateway integrations only activate when valid provider credentials are supplied server-side. Selecting one here does not simulate transactions.
            </div>
          </div>
        </div>
        <div style={{ marginTop: 14 }}><button className="btn btn-gold">Save Settings</button></div>
      </form>
    </div>
  );
}

export function SystemPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState('health');
  const [health, setHealth] = useState(null);
  const [security, setSecurity] = useState(null);
  const [metrics, setMetrics] = useState(null);
  const [errors, setErrors] = useState(null);
  const [settings, setSettings] = useState(null);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const isSuper = user.role === 'SUPER_ADMIN';

  const load = () => {
    setErr('');
    get('/api/system/health').then(setHealth).catch(e => setErr(e.message));
    get('/api/system/security').then(setSecurity).catch(() => setSecurity([]));
    get('/api/system/metrics').then(setMetrics).catch(() => setMetrics(null));
    get('/api/system/errors').then(setErrors).catch(() => setErrors([]));
    if (isSuper) get('/api/settings').then(setSettings).catch(() => {});
  };
  useEffect(load, []);
  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(''), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const saveSettings = async (e) => {
    e.preventDefault();
    try {
      await put('/api/settings', settings);
      setToast('Settings saved');
    } catch (ex) {
      setErr(ex.message);
    }
  };

  if (err) return <ErrorBox message={err} onRetry={load}/>;

  const tabs = [
    { id: 'health', label: 'Database Health' },
    { id: 'security', label: 'Security Events' },
    { id: 'api', label: 'API Monitoring' },
    { id: 'errors', label: 'Error Logs' },
  ];
  if (isSuper) tabs.push({ id: 'settings', label: 'Settings' });

  let body = null;
  if (tab === 'health') body = <HealthTab health={health}/>;
  else if (tab === 'security') body = <SecurityTab security={security}/>;
  else if (tab === 'api') body = <ApiTab metrics={metrics}/>;
  else if (tab === 'errors') body = <ErrorsTab errors={errors}/>;
  else if (tab === 'settings' && isSuper) body = <SettingsTab settings={settings} onChange={setSettings} onSave={saveSettings}/>;

  return (
    <div>
      <div className="page-head">
        <div>
          <h2>System</h2>
          <div className="sub"><span className="gold-rule"/> Database health, security events, API monitoring, error logs and settings</div>
        </div>
        <button className="btn" onClick={load}>Refresh</button>
      </div>
      <Tabs tabs={tabs} value={tab} onChange={setTab}/>
      {body}
      <Toast message={toast}/>
    </div>
  );
}


// ---------------- SETTINGS (account) ----------------
export function SettingsPage() {
  const { user } = useAuth();
  const [pw, setPw] = useState({ current: '', next: '' });
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(''), 3000); return () => clearTimeout(t); } }, [toast]);
  const changePw = async (e) => {
    e.preventDefault(); setErr('');
    try { await post('/api/auth/change-password', pw); setPw({ current: '', next: '' }); setToast('Password changed'); }
    catch (ex) { setErr(ex.message); }
  };
  return (
    <div>
      <div className="page-head"><div><h2>Settings</h2><div className="sub"><span className="gold-rule"/> Your account</div></div></div>
      {err && <div className="card" style={{ marginBottom: 12, borderColor: '#5B1F24', color: '#FCA5A5' }}>{err}</div>}
      <div className="card" style={{ maxWidth: 640 }}>
        <div className="card-head"><h3><KeyRound size={17}/> Change Password</h3></div>
        <p style={{ color: 'var(--muted)', fontSize: 12.5, marginTop: 0 }}>Signed in as {user?.name} ({user?.role})</p>
        <form onSubmit={changePw}>
          <div className="form-grid">
            <div className="field"><label>Current password</label><input className="input" type="password" required value={pw.current} onChange={e => setPw({ ...pw, current: e.target.value })}/></div>
            <div className="field"><label>New password (min 8)</label><input className="input" type="password" required value={pw.next} onChange={e => setPw({ ...pw, next: e.target.value })}/></div>
          </div>
          <div style={{ marginTop: 14 }}><button className="btn btn-gold">Update Password</button></div>
        </form>
      </div>
      <Toast message={toast}/>
    </div>
  );
}

// ---------------- SUPPORT ----------------
export function SupportPage() {
  return (
    <div>
      <div className="page-head"><div><h2>Support</h2><div className="sub"><span className="gold-rule"/> VELCOR support & platform information</div></div></div>
      <div className="grid-main" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Need help?</h3>
          <p style={{ color: 'var(--muted)', lineHeight: 1.7 }}>
            VELCOR Support — <b style={{ color: 'var(--text)' }}>support@velcor.com</b> · Nairobi, Kenya<br/>
            For account issues, password recovery, or client onboarding, contact the VELCOR team.
          </p>
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Security & architecture</h3>
          <ul style={{ color: 'var(--muted)', lineHeight: 1.9, fontSize: 13 }}>
            <li>Roles: SUPER_ADMIN · VELCOR_STAFF · CLIENT_OWNER · CLIENT_STAFF</li>
            <li>Strict tenant isolation — server-enforced on every query</li>
            <li>bcrypt hashing, JWT httpOnly sessions, lockout, CSRF, audit logs</li>
            <li>PostgreSQL with migrations and indexed foreign keys</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
