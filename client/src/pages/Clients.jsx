import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Plus, Pencil, Trash2, Ban, CheckCircle, X, Eye, ArrowUpDown } from 'lucide-react';
import { get, post, put, del, fmtKSh } from '../api';
import { useAuth } from '../AuthContext';
import { Spinner, Empty, ConfirmDialog, Pagination, Toast, Avatar } from '../components/ui';

const MODULES = ['orders','products','menu','customers','payments','bookings','reports','settings'];
const AVATAR_COLORS = ['#4A4438','#5C5548','#6B6152','#3A3A40','#7A6E5A','#8A7D63','#2E2E33','#6B5D45','#57514A','#45413A','#6E6355','#3F3B34'];
const empty = { name:'', domain:'', business_type:'Retail', plan:'Starter', contact_email:'', phone:'', modules:['orders','products','customers','payments','reports','settings'], owner_name:'', owner_email:'', owner_password:'' };

export default function Clients() {
  const { isMaster } = useAuth();
  const [data, setData] = useState({ rows: [], total: 0, page: 1, limit: 10 });
  const [page, setPage] = useState(1);
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get('q') || '');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState('id');
  const [dir, setDir] = useState('desc');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(empty);
  const [confirm, setConfirm] = useState(null);
  const [summary, setSummary] = useState(null);
  const loc = useLocation();
  const firstQ = useRef(true);

  const load = () => {
    setLoading(true); setErr('');
    const p = new URLSearchParams({ format: 'page', page: String(page), limit: '10', sort, dir });
    if (q) p.set('q', q);
    if (status) p.set('status', status);
    get(`/api/clients?${p}`).then(setData).catch(e => setErr(e.message)).finally(() => setLoading(false));
  };
  useEffect(load, [page, sort, dir, status]);
  useEffect(() => {
    if (firstQ.current) { firstQ.current = false; return; } // skip mount: [page] effect already loaded
    const t = setTimeout(() => { setPage(1); load(); }, 350);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    const uq = new URLSearchParams(loc.search).get('q') || '';
    if (uq && uq !== q) setQ(uq);
  }, [loc.search]);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(''), 3000); return () => clearTimeout(t); } }, [toast]);

  const toggleSort = (key) => {
    if (sort === key) setDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSort(key); setDir('asc'); }
  };
  const openNew = () => { setEditing(null); setForm(empty); setErr(''); setOpen(true); };
  const openEdit = (c) => {
    setEditing(c);
    setForm({ ...c, modules: Array.isArray(c.modules) ? c.modules : JSON.parse(c.modules || '[]'), owner_name: '', owner_email: '', owner_password: '' });
    setErr(''); setOpen(true);
  };
  const openSummary = (c) => { setSummary({ loading: true }); get(`/api/clients/${c.id}/summary`).then(setSummary).catch(e => setSummary({ error: e.message })); };

  const save = async (e) => {
    e.preventDefault(); setErr('');
    try {
      if (editing) { await put(`/api/clients/${editing.id}`, form); setToast('Client updated'); }
      else { await post('/api/clients', form); setToast('Client created with website + owner account'); }
      setOpen(false); load();
    } catch (ex) { setErr(ex.message); }
  };
  const act = async (fn, msg) => { try { await fn(); setToast(msg); load(); } catch (ex) { setErr(ex.message); } };

  const Th = ({ k, children }) => (
    <th style={{ cursor: 'pointer', userSelect: 'none' }} onClick={() => toggleSort(k)}>
      {children} <ArrowUpDown size={11} style={{ verticalAlign: -1, opacity: sort === k ? 1 : 0.4 }}/>
    </th>
  );

  return (
    <div>
      <div className="page-head">
        <div><h2>Clients</h2><div className="sub"><span className="gold-rule"/> Manage all VELCOR client businesses</div></div>
        {isMaster && <button className="btn btn-gold" onClick={openNew}><Plus size={16}/> Add Client</button>}
      </div>
      {err && <div className="card" style={{ marginBottom: 12, borderColor: '#5B1F24', color: '#FCA5A5' }}>{err}</div>}

      <div className="toolbar">
        <input className="input" placeholder="Search clients…" value={q} onChange={e => setQ(e.target.value)} style={{ minWidth: 240 }}/>
        <select className="input" value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All statuses</option><option>Active</option><option>Pending</option><option>Suspended</option>
        </select>
        <div className="spacer"/><span style={{ color: 'var(--muted)', fontSize: 12.5 }}>{data.total} clients</span>
      </div>

      <div className="table-wrap">
        {loading ? <Spinner/> : data.rows.length === 0 ? <Empty message="No clients match this search."/> : (
          <table>
            <thead><tr>
              <Th k="name">Client</Th><Th k="domain">Domain</Th><Th k="business_type">Business</Th><Th k="plan">Plan</Th><Th k="status">Status</Th>
              <th>Modules</th><th>Contact</th><th>Actions</th>
            </tr></thead>
            <tbody>
              {data.rows.map((c, i) => {
                const mods = Array.isArray(c.modules) ? c.modules : JSON.parse(c.modules || '[]');
                return (
                  <tr key={c.id}>
                    <td><div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                      <Avatar name={c.name} color={AVATAR_COLORS[i % AVATAR_COLORS.length]}/>
                      <div><b>{c.name}</b><div style={{ fontSize: 11, color: 'var(--muted)' }}>#{c.id} · {c.slug}</div></div>
                    </div></td>
                    <td>{c.domain}</td><td>{c.business_type}</td><td>{c.plan}</td>
                    <td><span className={`status-pill ${String(c.status).toLowerCase()}`}>{c.status}</span></td>
                    <td style={{ fontSize: 11.5, color: 'var(--muted)', maxWidth: 180 }}>{mods.join(', ')}</td>
                    <td style={{ fontSize: 12.5 }}>{c.contact_email}<div style={{ color: 'var(--muted)', fontSize: 11.5 }}>{c.phone}</div></td>
                    <td><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button className="btn btn-sm" onClick={() => openSummary(c)} title="View profile"><Eye size={13}/></button>
                      <button className="btn btn-sm" onClick={() => openEdit(c)}><Pencil size={13}/> Edit</button>
                      {isMaster && c.status !== 'Suspended' && <button className="btn btn-sm btn-danger" onClick={() => act(() => post(`/api/clients/${c.id}/suspend`, {}), 'Client suspended')}><Ban size={13}/></button>}
                      {isMaster && c.status === 'Suspended' && <button className="btn btn-sm" onClick={() => act(() => post(`/api/clients/${c.id}/reactivate`, {}), 'Client reactivated')}><CheckCircle size={13}/></button>}
                      {isMaster && <button className="btn btn-sm btn-danger" onClick={() => setConfirm(c)}><Trash2 size={13}/></button>}
                    </div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <Pagination page={data.page} limit={data.limit} total={data.total} onPage={setPage}/>

      {/* create / edit modal */}
      {open && (
        <div className="modal-back" onClick={() => setOpen(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3>{editing ? 'Edit Client' : 'Add New Client'}</h3>
              <button className="btn btn-sm" onClick={() => setOpen(false)}><X size={15}/></button>
            </div>
            {err && <div style={{ color: '#FCA5A5', marginBottom: 10, fontSize: 13 }}>{err}</div>}
            <form onSubmit={save}>
              <div className="form-grid">
                <div className="field"><label>Business name *</label><input className="input" required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}/></div>
                <div className="field"><label>Domain *</label><input className="input" required value={form.domain} onChange={e => setForm({ ...form, domain: e.target.value })} placeholder="bakery.velcor.com"/></div>
                <div className="field"><label>Business type</label>
                  <select className="input" value={form.business_type} onChange={e => setForm({ ...form, business_type: e.target.value })}>
                    {['Bakery','Restaurant','Retail','Travel','Events','Fitness','Pharmacy','Beauty','Logistics','Education','Real Estate','Café','Services'].map(b => <option key={b}>{b}</option>)}
                  </select>
                </div>
                <div className="field"><label>Plan</label>
                  <select className="input" value={form.plan} onChange={e => setForm({ ...form, plan: e.target.value })}><option>Starter</option><option>Growth</option><option>Scale</option></select>
                </div>
                <div className="field"><label>Contact email *</label><input className="input" required type="email" value={form.contact_email} onChange={e => setForm({ ...form, contact_email: e.target.value })}/></div>
                <div className="field"><label>Phone</label><input className="input" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })}/></div>
                <div className="field full"><label>Enabled modules (configurable per business)</label>
                  <div className="checks">{MODULES.map(m => (
                    <label className="check" key={m}>
                      <input type="checkbox" checked={form.modules.includes(m)}
                        onChange={e => setForm({ ...form, modules: e.target.checked ? [...form.modules, m] : form.modules.filter(x => x !== m) })}/>
                      {m}
                    </label>
                  ))}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 6 }}>
                    Restaurant → orders + menu · Bakery → orders + products · Retail → orders + products · Services → bookings + customers
                  </div>
                </div>
                {!editing && <>
                  <div className="field"><label>Owner name</label><input className="input" value={form.owner_name} onChange={e => setForm({ ...form, owner_name: e.target.value })}/></div>
                  <div className="field"><label>Owner email</label><input className="input" type="email" value={form.owner_email} onChange={e => setForm({ ...form, owner_email: e.target.value })}/></div>
                  <div className="field full"><label>Owner password (min 8)</label><input className="input" type="password" value={form.owner_password} onChange={e => setForm({ ...form, owner_password: e.target.value })} placeholder="Creates CLIENT_OWNER login"/></div>
                </>}
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 18 }}>
                <button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button>
                <button className="btn btn-gold" type="submit">{editing ? 'Save Changes' : 'Create Client'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* profile summary modal */}
      {summary && (
        <div className="modal-back" onClick={() => setSummary(null)}>
          <div className="modal" style={{ maxWidth: 720 }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3>{summary.loading ? 'Loading profile…' : summary.client?.name}</h3>
              <button className="btn btn-sm" onClick={() => setSummary(null)}><X size={15}/></button>
            </div>
            {summary.error && <div style={{ color: '#FCA5A5' }}>{summary.error}</div>}
            {summary.loading && <Spinner/>}
            {!summary.loading && !summary.error && summary.client && (
              <div>
                <div className="kpi-row" style={{ marginBottom: 14 }}>
                  <div className="kpi"><div className="v">{summary.orders}</div><div className="l">Orders</div></div>
                  <div className="kpi"><div className="v">{fmtKSh(summary.revenue)}</div><div className="l">Revenue</div></div>
                  <div className="kpi"><div className="v">{summary.customers}</div><div className="l">Customers</div></div>
                  <div className="kpi"><div className="v">{summary.products}</div><div className="l">Products</div></div>
                  <div className="kpi"><div className="v">{summary.staff}</div><div className="l">Staff</div></div>
                </div>
                <div className="detail-grid" style={{ marginBottom: 14 }}>
                  <div><label>Status</label><span className={`status-pill ${summary.client.status.toLowerCase()}`}>{summary.client.status}</span></div>
                  <div><label>Plan</label><b>{summary.client.plan}</b></div>
                  <div><label>Business</label>{summary.client.business_type}</div>
                  <div><label>Domain</label>{summary.client.domain}</div>
                  <div><label>Contact</label>{summary.client.contact_email}</div>
                  <div><label>Subscription</label>{summary.subscription ? `${summary.subscription.plan} · ${summary.subscription.status}` : '—'}</div>
                </div>
                <h4 style={{ margin: '0 0 8px' }}>Websites</h4>
                {summary.websites.map(w => (
                  <div key={w.id} style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 13, padding: '6px 0', borderBottom: '1px solid #1F1F24' }}>
                    <b>{w.name}</b><span style={{ color: 'var(--muted)' }}>{w.domain}</span><span className={`status-pill ${w.status.toLowerCase()}`}>{w.status}</span>
                  </div>
                ))}
                <h4 style={{ margin: '14px 0 8px' }}>Recent activity</h4>
                {summary.activity.length === 0 && <div style={{ color: 'var(--muted)', fontSize: 13 }}>No activity recorded yet.</div>}
                {summary.activity.map(a => (
                  <div key={a.id} style={{ display: 'flex', gap: 10, fontSize: 12.5, padding: '5px 0', borderBottom: '1px solid #1F1F24' }}>
                    <b style={{ color: 'var(--muted)', minWidth: 150 }}>{a.action}</b>
                    <span style={{ flex: 1 }}>{a.details}</span>
                    <span style={{ color: 'var(--muted)' }}>{a.created_at}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog open={!!confirm} title="Delete client?"
        message={`“${confirm?.name}” and all of its websites, orders, products, customers, payments and staff accounts will be permanently deleted. This cannot be undone.`}
        confirmLabel="Delete client" onCancel={() => setConfirm(null)}
        onConfirm={() => act(() => del(`/api/clients/${confirm.id}`).then(() => setConfirm(null)), 'Client deleted')}/>
      <Toast message={toast}/>
    </div>
  );
}
