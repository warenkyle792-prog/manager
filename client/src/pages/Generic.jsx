import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Plus, Pencil, Trash2, X, Upload, Layers, Eye, RotateCcw, CheckCircle, CalendarClock } from 'lucide-react';
import { get, post, put, del, fmtKSh, fmtNum } from '../api';
import { useAuth } from '../AuthContext';
import { Spinner, Empty, StatusPill, ConfirmDialog, Toast, Avatar, Pagination } from '../components/ui';

// shared: debounced list loading without a duplicate fetch on mount
function useFirstRef() {
  const ref = useRef(false);
  return ref;
}

const AVATAR_COLORS = ['#4A4438','#5C5548','#6B6152','#3A3A40','#7A6E5A','#8A7D63','#2E2E33','#6B5D45','#57514A','#45413A','#6E6355','#3F3B34'];

// ---------------- WEBSITES ----------------
export function WebsitesPage() {
  const { isMaster, user } = useAuth();
  const canManage = isMaster || user?.role === 'CLIENT_OWNER'; // staff get read-only
  const [rows, setRows] = useState([]);
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ client_id: '', name: '', domain: '', status: 'Online' });
  const [config, setConfig] = useState(null); // { website, modules: [] }
  const [confirm, setConfirm] = useState(null);
  const [activity, setActivity] = useState(null);

  const load = () => { setLoading(true); get('/api/websites').then(setRows).catch(e => setErr(e.message)).finally(() => setLoading(false)); };
  useEffect(load, []);
  useEffect(() => { if (isMaster) get('/api/clients').then(setClients).catch(() => {}); }, [isMaster]);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(''), 3000); return () => clearTimeout(t); } }, [toast]);

  const openNew = () => { setEditing(null); setForm({ client_id: '', name: '', domain: '', status: 'Online' }); setErr(''); setOpen(true); };
  const openEdit = (w) => { setEditing(w); setForm({ client_id: w.client_id, name: w.name, domain: w.domain, status: w.status }); setErr(''); setOpen(true); };
  const save = async (e) => {
    e.preventDefault(); setErr('');
    try {
      const payload = { ...form };
      if (payload.client_id) payload.client_id = Number(payload.client_id);
      if (editing) { await put(`/api/websites/${editing.id}`, payload); setToast('Website updated'); }
      else { await post('/api/websites', payload); setToast('Website registered'); }
      setOpen(false); load();
    } catch (ex) { setErr(ex.message); }
  };
  const saveConfig = async () => {
    try {
      await put(`/api/websites/${config.website.id}`, { config: config.website.config || {}, modules: config.modules });
      setToast('Website configuration saved'); setConfig(null); load();
    } catch (e) { setErr(e.message); }
  };
  const remove = async () => {
    try { await del(`/api/websites/${confirm.id}`); setToast('Website deleted'); } catch (e) { setErr(e.message); }
    setConfirm(null); load();
  };
  const showActivity = (w) => { setActivity({ w, rows: null }); get(`/api/websites/${w.id}/activity`).then(r => setActivity({ w, rows: r })).catch(e => setActivity({ w, rows: [], error: e.message })); };

  return (
    <div>
      <div className="page-head">
        <div><h2>Websites</h2><div className="sub"><span className="gold-rule"/> Register, assign and monitor client websites</div></div>
        {canManage && <button className="btn btn-gold" onClick={openNew}><Plus size={16}/> Register Website</button>}
      </div>
      {err && <div className="card" style={{ marginBottom: 12, borderColor: '#5B1F24', color: '#FCA5A5' }}>{err}</div>}
      <div className="table-wrap">
        {loading ? <Spinner/> : rows.length === 0 ? <Empty message="No websites registered yet."/> : (
          <table>
            <thead><tr><th>Website</th><th>Domain</th><th>Status</th><th>Visitors</th><th>Revenue</th><th>Growth</th><th>Modules</th><th>Actions</th></tr></thead>
            <tbody>
              {rows.map((w, i) => (
                <tr key={w.id}>
                  <td><div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                    <Avatar name={w.name} color={AVATAR_COLORS[i % AVATAR_COLORS.length]}/>
                    <div><b>{w.name}</b><div style={{ fontSize: 11, color: 'var(--muted)' }}>{w.client_name}</div></div>
                  </div></td>
                  <td>{w.domain}</td>
                  <td><StatusPill value={w.status}/></td>
                  <td>{fmtNum(w.visitors)}</td>
                  <td>{fmtKSh(w.revenue)}</td>
                  <td style={{ color: w.growth >= 0 ? 'var(--green)' : 'var(--red)' }}>{w.growth >= 0 ? '↑' : '↓'} {Math.abs(w.growth)}%</td>
                  <td style={{ fontSize: 11.5, color: 'var(--muted)' }}>{(Array.isArray(w.modules) ? w.modules : []).length ? w.modules.join(', ') : '—'}</td>
                  <td><div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {canManage && <button className="btn btn-sm" onClick={() => openEdit(w)}><Pencil size={13}/></button>}
                    {canManage && <button className="btn btn-sm" title="Configure modules & settings" onClick={() => setConfig({ website: { ...w, config: w.config || {} }, modules: Array.isArray(w.modules) ? w.modules : [] })}><Layers size={13}/></button>}
                    <button className="btn btn-sm" title="View activity" onClick={() => showActivity(w)}><Eye size={13}/></button>
                    {canManage && <button className="btn btn-sm btn-danger" onClick={() => setConfirm(w)}><Trash2 size={13}/></button>}
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {open && (
        <div className="modal-back" onClick={() => setOpen(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><h3>{editing ? 'Edit Website' : 'Register Website'}</h3><button className="btn btn-sm" onClick={() => setOpen(false)}><X size={15}/></button></div>
            <form onSubmit={save}>
              <div className="form-grid">
                {isMaster && <div className="field full"><label>Assign to client *</label>
                  <select className="input" required value={form.client_id} onChange={e => setForm({ ...form, client_id: e.target.value })}>
                    <option value="">Select client…</option>{clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select></div>}
                <div className="field"><label>Name *</label><input className="input" required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}/></div>
                <div className="field"><label>Domain *</label><input className="input" required value={form.domain} onChange={e => setForm({ ...form, domain: e.target.value })}/></div>
                {isMaster && <div className="field full"><label>Status</label>
                  <select className="input" value={form.status} onChange={e => setForm({ ...form, status: e.target.value })}><option>Online</option><option>Pending</option><option>Suspended</option></select>
                </div>}
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16 }}>
                <button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button>
                <button className="btn btn-gold">{editing ? 'Save' : 'Register'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {config && (
        <div className="modal-back" onClick={() => setConfig(null)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><h3>Configure — {config.website.name}</h3><button className="btn btn-sm" onClick={() => setConfig(null)}><X size={15}/></button></div>
            <div className="field"><label>Website modules</label>
              <div className="checks">{['orders','menu','products','customers','payments','bookings','reports','seo','blog','chat'].map(m => (
                <label className="check" key={m}>
                  <input type="checkbox" checked={config.modules.includes(m)}
                    onChange={e => setConfig({ ...config, modules: e.target.checked ? [...config.modules, m] : config.modules.filter(x => x !== m) })}/>
                  {m}
                </label>
              ))}</div>
            </div>
            <div className="field"><label>Configuration (JSON key/value pairs)</label>
              {Object.entries(config.website.config || {}).map(([k, v], i) => (
                <div key={i} className="item-row">
                  <input className="input" value={k} placeholder="key" onChange={e => {
                    const entries = Object.entries(config.website.config);
                    entries[i] = [e.target.value, v];
                    setConfig({ ...config, website: { ...config.website, config: Object.fromEntries(entries) } });
                  }} style={{ flex: 1 }}/>
                  <input className="input" value={String(v)} placeholder="value" onChange={e => {
                    const entries = Object.entries(config.website.config);
                    entries[i] = [k, e.target.value];
                    setConfig({ ...config, website: { ...config.website, config: Object.fromEntries(entries) } });
                  }} style={{ flex: 2 }}/>
                  <button className="btn btn-sm btn-danger" onClick={() => {
                    const entries = Object.entries(config.website.config).filter(([ok]) => ok !== k);
                    setConfig({ ...config, website: { ...config.website, config: Object.fromEntries(entries) } });
                  }}><Trash2 size={13}/></button>
                </div>
              ))}
              <button className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => setConfig({ ...config, website: { ...config.website, config: { ...(config.website.config || {}), ['key' + Date.now().toString(36)]: '' } } })}><Plus size={13}/> Add setting</button>
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16 }}>
              <button className="btn" onClick={() => setConfig(null)}>Cancel</button>
              <button className="btn btn-gold" onClick={saveConfig}>Save Configuration</button>
            </div>
          </div>
        </div>
      )}

      {activity && (
        <div className="modal-back" onClick={() => setActivity(null)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><h3>Activity — {activity.w.name}</h3><button className="btn btn-sm" onClick={() => setActivity(null)}><X size={15}/></button></div>
            {!activity.rows && <Spinner/>}
            {activity.rows && activity.rows.length === 0 && <Empty message="No activity recorded for this website."/>}
            {activity.rows?.map(a => (
              <div key={a.id} style={{ display: 'flex', gap: 10, fontSize: 12.5, padding: '6px 0', borderBottom: '1px solid #1F1F24' }}>
                <b style={{ color: 'var(--muted)', minWidth: 140 }}>{a.action}</b><span style={{ flex: 1 }}>{a.details}</span><span style={{ color: 'var(--muted)' }}>{a.created_at}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <ConfirmDialog open={!!confirm} title="Delete website?" message={`“${confirm?.name}” will be permanently removed. Order history is preserved.`}
        confirmLabel="Delete" onCancel={() => setConfirm(null)} onConfirm={remove}/>
      <Toast message={toast}/>
    </div>
  );
}

// ---------------- PRODUCTS (images, categories, availability) ----------------
export function ProductsPage() {
  const { isMaster, can } = useAuth();
  const loc = useLocation();
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({ total: 0, page: 1, limit: 15 });
  const [page, setPage] = useState(1);
  const [cats, setCats] = useState([]);
  const [clients, setClients] = useState([]);
  const [filterCat, setFilterCat] = useState('');
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get('q') || '');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ client_id: '', name: '', sku: '', price: '', stock: '', category: 'General', status: 'Active', description: '', image: '', available: true });
  const [showCats, setShowCats] = useState(false);
  const [newCat, setNewCat] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef();
  const firstQ = useFirstRef();

  const load = () => {
    setLoading(true);
    const p = new URLSearchParams({ format: 'page', page: String(page), limit: '15' });
    if (filterCat) p.set('category', filterCat);
    if (q) p.set('q', q);
    get(`/api/products?${p}`).then(d => { setRows(d.rows); setMeta(d); }).catch(e => setErr(e.message)).finally(() => setLoading(false));
    get('/api/categories').then(setCats).catch(() => {});
  };
  useEffect(load, [page]);
  useEffect(() => {
    if (firstQ.current) { firstQ.current = false; return; }
    const t = setTimeout(() => { if (page !== 1) setPage(1); else load(); }, 300);
    return () => clearTimeout(t);
  }, [q, filterCat]);
  useEffect(() => {
    const uq = new URLSearchParams(loc.search).get('q') || '';
    if (uq && uq !== q) setQ(uq);
  }, [loc.search]);
  useEffect(() => { if (isMaster) get('/api/clients').then(setClients).catch(() => {}); }, [isMaster]);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(''), 3000); return () => clearTimeout(t); } }, [toast]);

  const openNew = () => { setEditing(null); setForm({ client_id: '', name: '', sku: '', price: '', stock: '', category: cats[0]?.name || 'General', status: 'Active', description: '', image: '', available: true }); setErr(''); setOpen(true); };
  const openEdit = (p) => { setEditing(p); setForm({ ...p, price: String(p.price), stock: String(p.stock), available: !!p.available }); setErr(''); setOpen(true); };

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true); setErr('');
    try {
      const dataUrl = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(file); });
      const d = await post('/api/upload', { data: dataUrl, filename: file.name });
      setForm(f => ({ ...f, image: d.url }));
      setToast('Image uploaded');
    } catch (ex) { setErr(ex.message); } finally { setUploading(false); if (fileRef.current) fileRef.current.value = ''; }
  };
  const save = async (e) => {
    e.preventDefault(); setErr('');
    try {
      const payload = { ...form, price: Number(form.price), stock: Number(form.stock) };
      if (payload.client_id) payload.client_id = Number(payload.client_id);
      if (editing) { await put(`/api/products/${editing.id}`, payload); setToast('Product updated'); }
      else { await post('/api/products', payload); setToast('Product created'); }
      setOpen(false); load();
    } catch (ex) { setErr(ex.message); }
  };
  const remove = async () => {
    try { await del(`/api/products/${confirm.id}`); setToast('Product deleted'); } catch (e) { setErr(e.message); }
    setConfirm(null); load();
  };
  const addCat = async () => {
    try { await post('/api/categories', { name: newCat }); setNewCat(''); setToast('Category added'); get('/api/categories').then(setCats).catch(() => {}); }
    catch (e) { setErr(e.message); }
  };
  const delCat = async (c) => {
    try { await del(`/api/categories/${c.id}`); setToast('Category deleted'); get('/api/categories').then(setCats).catch(() => {}); load(); }
    catch (e) { setErr(e.message); }
  };
  const toggleAvailable = async (p) => {
    try { await put(`/api/products/${p.id}`, { available: !p.available }); load(); } catch (e) { setErr(e.message); }
  };

  return (
    <div>
      <div className="page-head">
        <div><h2>Products</h2><div className="sub"><span className="gold-rule"/> Catalog, inventory, images and categories</div></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn" onClick={() => setShowCats(true)}><Layers size={15}/> Categories</button>
          {can('products:create') && <button className="btn btn-gold" onClick={openNew}><Plus size={16}/> Add Product</button>}
        </div>
      </div>
      {err && <div className="card" style={{ marginBottom: 12, borderColor: '#5B1F24', color: '#FCA5A5' }}>{err}</div>}

      <div className="toolbar">
        <div className="search" style={{ maxWidth: 260, borderRadius: 10 }}>
          <input placeholder="Search name or SKU…" value={q} onChange={e => setQ(e.target.value)} style={{ background: 'none', border: 'none', outline: 'none', color: 'var(--text)', width: '100%', fontSize: 13 }}/>
        </div>
        <select className="input" value={filterCat} onChange={e => setFilterCat(e.target.value)}>
          <option value="">All categories</option>{cats.map(c => <option key={c.id}>{c.name}</option>)}
        </select>
        <div className="spacer"/><span style={{ color: 'var(--muted)', fontSize: 12.5 }}>{meta.total} products</span>
      </div>

      <div className="table-wrap">
        {loading ? <Spinner/> : rows.length === 0 ? <Empty message="No products yet. Add your first product." action={can('products:create') ? <button className="btn btn-gold btn-sm" onClick={openNew}>Add Product</button> : null}/> : (
          <table>
            <thead><tr><th>Product</th><th>SKU</th><th>Category</th><th>Price</th><th>Stock</th><th>Availability</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {rows.map(p => (
                <tr key={p.id}>
                  <td><div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                    {p.image ? <img src={p.image} alt="" loading="lazy" style={{ width: 36, height: 36, borderRadius: 8, objectFit: 'cover', border: '1px solid var(--line)' }}/> :
                      <div style={{ width: 36, height: 36, borderRadius: 8, background: '#23232A', display: 'grid', placeItems: 'center', fontSize: 15 }}>📦</div>}
                    <div><b>{p.name}</b><div style={{ fontSize: 11, color: 'var(--muted)', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.description}</div></div>
                  </div></td>
                  <td>{p.sku}</td><td>{p.category}</td><td>{fmtKSh(p.price)}</td><td>{p.stock}</td>
                  <td><button className="btn btn-sm" disabled={!can('products:update')} onClick={() => toggleAvailable(p)} style={{ color: p.available ? 'var(--green)' : 'var(--red)' }}>
                    {p.available ? <><CheckCircle size={13}/> Available</> : <><X size={13}/> Unavailable</>}
                  </button></td>
                  <td><StatusPill value={p.status}/></td>
                  <td><div style={{ display: 'flex', gap: 6 }}>
                    {can('products:update') && <button className="btn btn-sm" onClick={() => openEdit(p)}><Pencil size={13}/></button>}
                    {can('products:delete') && <button className="btn btn-sm btn-danger" onClick={() => setConfirm(p)}><Trash2 size={13}/></button>}
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {open && (
        <div className="modal-back" onClick={() => setOpen(false)}>
          <div className="modal" style={{ maxWidth: 640 }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><h3>{editing ? 'Edit Product' : 'Add Product'}</h3><button className="btn btn-sm" onClick={() => setOpen(false)}><X size={15}/></button></div>
            <form onSubmit={save}>
              <div className="form-grid">
                {isMaster && <div className="field full"><label>Client *</label>
                  <select className="input" required value={form.client_id} onChange={e => setForm({ ...form, client_id: e.target.value })}>
                    <option value="">Select client…</option>{clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select></div>}
                <div className="field"><label>Name *</label><input className="input" required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}/></div>
                <div className="field"><label>SKU *</label><input className="input" required value={form.sku} onChange={e => setForm({ ...form, sku: e.target.value })}/></div>
                <div className="field"><label>Price (KSh) *</label><input className="input" type="number" min="0" required value={form.price} onChange={e => setForm({ ...form, price: e.target.value })}/></div>
                <div className="field"><label>Stock</label><input className="input" type="number" min="0" value={form.stock} onChange={e => setForm({ ...form, stock: e.target.value })}/></div>
                <div className="field"><label>Category</label>
                  <select className="input" value={form.category} onChange={e => setForm({ ...form, category: e.target.value })}>
                    {!cats.find(c => c.name === form.category) && form.category && <option>{form.category}</option>}
                    {cats.map(c => <option key={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div className="field"><label>Status</label>
                  <select className="input" value={form.status} onChange={e => setForm({ ...form, status: e.target.value })}><option>Active</option><option>Low Stock</option><option>Out of Stock</option></select>
                </div>
                <div className="field full"><label>Description</label>
                  <textarea className="input" rows={2} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })}/>
                </div>
                <div className="field full"><label>Product image</label>
                  <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                    {form.image && <img src={form.image} alt="" style={{ width: 56, height: 56, borderRadius: 10, objectFit: 'cover', border: '1px solid var(--line)' }}/>}
                    <input ref={fileRef} type="file" accept="image/*" onChange={onFile} className="input" disabled={uploading}/>
                    {form.image && <button type="button" className="btn btn-sm btn-danger" onClick={() => setForm({ ...form, image: '' })}><Trash2 size={13}/></button>}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4 }}>{uploading ? 'Uploading…' : 'PNG/JPG/WEBP up to 4MB — stored on the server and served from /uploads.'}</div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16 }}>
                <button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button>
                <button className="btn btn-gold">{editing ? 'Save' : 'Create'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showCats && (
        <div className="modal-back" onClick={() => setShowCats(false)}>
          <div className="modal" style={{ maxWidth: 460 }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><h3>Categories</h3><button className="btn btn-sm" onClick={() => setShowCats(false)}><X size={15}/></button></div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
              <input className="input" placeholder="New category name" value={newCat} onChange={e => setNewCat(e.target.value)} style={{ flex: 1 }}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addCat(); } }}/>
              <button className="btn btn-gold" onClick={addCat} disabled={!newCat.trim()}><Plus size={15}/></button>
            </div>
            {cats.length === 0 && <Empty message="No categories yet."/>}
            {cats.map(c => (
              <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderBottom: '1px solid #1F1F24', fontSize: 13.5 }}>
                <b style={{ flex: 1 }}>{c.name}</b><span style={{ color: 'var(--muted)', fontSize: 12 }}>{c.products} products</span>
                <button className="btn btn-sm btn-danger" onClick={() => delCat(c)}><Trash2 size={13}/></button>
              </div>
            ))}
          </div>
        </div>
      )}

      <Pagination page={meta.page} limit={meta.limit} total={meta.total} onPage={setPage}/>
      <ConfirmDialog open={!!confirm} title="Delete product?" message={`“${confirm?.name}” will be removed from the catalog. Past order lines referencing it are preserved.`}
        confirmLabel="Delete" onCancel={() => setConfirm(null)} onConfirm={remove}/>
      <Toast message={toast}/>
    </div>
  );
}

// ---------------- CUSTOMERS (profiles + order history) ----------------
export function CustomersPage() {
  const { isMaster, can } = useAuth();
  const loc = useLocation();
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({ total: 0, page: 1, limit: 15 });
  const [page, setPage] = useState(1);
  const [clients, setClients] = useState([]);
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get('q') || '');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ client_id: '', name: '', email: '', phone: '' });
  const [detail, setDetail] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const firstQ = useFirstRef();

  const load = () => {
    setLoading(true);
    const p = new URLSearchParams({ format: 'page', page: String(page), limit: '15' });
    if (q) p.set('q', q);
    get(`/api/customers?${p}`).then(d => { setRows(d.rows); setMeta(d); }).catch(e => setErr(e.message)).finally(() => setLoading(false));
  };
  useEffect(load, [page]);
  useEffect(() => {
    if (firstQ.current) { firstQ.current = false; return; }
    const t = setTimeout(() => { if (page !== 1) setPage(1); else load(); }, 300);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    const uq = new URLSearchParams(loc.search).get('q') || '';
    if (uq && uq !== q) setQ(uq);
  }, [loc.search]);
  useEffect(() => { if (isMaster) get('/api/clients').then(setClients).catch(() => {}); }, [isMaster]);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(''), 3000); return () => clearTimeout(t); } }, [toast]);

  const openNew = () => { setEditing(null); setForm({ client_id: '', name: '', email: '', phone: '' }); setErr(''); setOpen(true); };
  const openEdit = (c) => { setEditing(c); setForm({ client_id: c.client_id, name: c.name, email: c.email, phone: c.phone }); setErr(''); setOpen(true); };
  const openDetail = (c) => { setDetail({ loading: true }); get(`/api/customers/${c.id}`).then(setDetail).catch(e => setDetail({ error: e.message })); };
  const save = async (e) => {
    e.preventDefault(); setErr('');
    try {
      const payload = { ...form };
      if (payload.client_id) payload.client_id = Number(payload.client_id);
      if (editing) { await put(`/api/customers/${editing.id}`, payload); setToast('Customer updated'); }
      else { await post('/api/customers', payload); setToast('Customer added'); }
      setOpen(false); load();
    } catch (ex) { setErr(ex.message); }
  };
  const remove = async () => {
    try { await del(`/api/customers/${confirm.id}`); setToast('Customer deleted'); } catch (e) { setErr(e.message); }
    setConfirm(null); load();
  };

  return (
    <div>
      <div className="page-head">
        <div><h2>Customers</h2><div className="sub"><span className="gold-rule"/> Customer records, profiles and order history</div></div>
        {can('customers:update') && <button className="btn btn-gold" onClick={openNew}><Plus size={16}/> Add Customer</button>}
      </div>
      {err && <div className="card" style={{ marginBottom: 12, borderColor: '#5B1F24', color: '#FCA5A5' }}>{err}</div>}
      <div className="toolbar">
        <div className="search" style={{ maxWidth: 300, borderRadius: 10 }}>
          <input placeholder="Search name, email or phone…" value={q} onChange={e => setQ(e.target.value)} style={{ background: 'none', border: 'none', outline: 'none', color: 'var(--text)', width: '100%', fontSize: 13 }}/>
        </div>
        <div className="spacer"/><span style={{ color: 'var(--muted)', fontSize: 12.5 }}>{meta.total} customers</span>
      </div>
      <div className="table-wrap">
        {loading ? <Spinner/> : rows.length === 0 ? <Empty message="No customers found."/> : (
          <table>
            <thead><tr><th>Customer</th>{isMaster && <th>Client</th>}<th>Email</th><th>Phone</th><th>Orders</th><th>Total spent</th><th>Actions</th></tr></thead>
            <tbody>
              {rows.map(c => (
                <tr key={c.id}>
                  <td><b style={{ cursor: 'pointer' }} onClick={() => openDetail(c)}>{c.name}</b></td>
                  {isMaster && <td>{c.client_name}</td>}
                  <td>{c.email}</td><td>{c.phone || '—'}</td><td>{c.orders_count}</td><td>{fmtKSh(c.total_spent)}</td>
                  <td><div style={{ display: 'flex', gap: 6 }}>
                    <button className="btn btn-sm" onClick={() => openDetail(c)}><Eye size={13}/> Profile</button>
                    {can('customers:update') && <button className="btn btn-sm" onClick={() => openEdit(c)}><Pencil size={13}/></button>}
                    {can('customers:update') && <button className="btn btn-sm btn-danger" onClick={() => setConfirm(c)}><Trash2 size={13}/></button>}
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {open && (
        <div className="modal-back" onClick={() => setOpen(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><h3>{editing ? 'Edit Customer' : 'Add Customer'}</h3><button className="btn btn-sm" onClick={() => setOpen(false)}><X size={15}/></button></div>
            <form onSubmit={save}>
              <div className="form-grid">
                {isMaster && !editing && <div className="field full"><label>Client *</label>
                  <select className="input" required value={form.client_id} onChange={e => setForm({ ...form, client_id: e.target.value })}>
                    <option value="">Select client…</option>{clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select></div>}
                <div className="field"><label>Full name *</label><input className="input" required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}/></div>
                <div className="field"><label>Email *</label><input className="input" type="email" required value={form.email} onChange={e => setForm({ ...form, email: e.target.value })}/></div>
                <div className="field full"><label>Phone</label><input className="input" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })}/></div>
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16 }}>
                <button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button>
                <button className="btn btn-gold">{editing ? 'Save' : 'Add'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {detail && (
        <div className="modal-back" onClick={() => setDetail(null)}>
          <div className="modal" style={{ maxWidth: 620 }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3>{detail.loading ? 'Loading…' : detail.name}</h3>
              <button className="btn btn-sm" onClick={() => setDetail(null)}><X size={15}/></button>
            </div>
            {detail.loading && <Spinner/>}
            {detail.error && <div style={{ color: '#FCA5A5' }}>{detail.error}</div>}
            {!detail.loading && !detail.error && detail.id && (
              <div>
                <div className="detail-grid" style={{ marginBottom: 12 }}>
                  <div><label>Email</label>{detail.email}</div>
                  <div><label>Phone</label>{detail.phone || '—'}</div>
                  <div><label>Lifetime spend</label><b>{fmtKSh(detail.total_spent)}</b></div>
                  <div><label>Orders on record</label><b>{detail.orders_count}</b></div>
                  <div><label>Customer since</label>{detail.created_at}</div>
                </div>
                <h4 style={{ margin: '10px 0 8px' }}>Order history</h4>
                {detail.orders.length === 0 && <Empty message="No orders linked to this customer yet."/>}
                {detail.orders.length > 0 && (
                  <div className="table-wrap"><table>
                    <thead><tr><th>Ref</th><th>Total</th><th>Status</th><th>Fulfilment</th><th>Date</th></tr></thead>
                    <tbody>{detail.orders.map(o => (
                      <tr key={o.id}><td><b>#{o.ref}</b></td><td>{fmtKSh(o.total)}</td><td><StatusPill value={o.status}/></td>
                        <td>{o.fulfillment}</td><td style={{ fontSize: 12, color: 'var(--muted)' }}>{o.created_at}</td></tr>
                    ))}</tbody>
                  </table></div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <Pagination page={meta.page} limit={meta.limit} total={meta.total} onPage={setPage}/>
      <ConfirmDialog open={!!confirm} title="Delete customer?" message={`“${confirm?.name}” will be removed. Their past orders remain in history.`}
        confirmLabel="Delete" onCancel={() => setConfirm(null)} onConfirm={remove}/>
      <Toast message={toast}/>
    </div>
  );
}

// ---------------- PAYMENTS (manual records + refund tracking) ----------------
export function PaymentsPage() {
  const { isMaster, can } = useAuth();
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({ total: 0, page: 1, limit: 15 });
  const [page, setPage] = useState(1);
  const [clients, setClients] = useState([]);
  const [orderOptions, setOrderOptions] = useState([]);
  const [statusF, setStatusF] = useState('');
  const [refundF, setRefundF] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ client_id: '', amount: '', method: 'M-Pesa', status: 'Paid', transaction_ref: '', order_id: '' });
  const [gateway, setGateway] = useState('disabled');

  const load = () => {
    setLoading(true);
    const p = new URLSearchParams({ format: 'page', page: String(page), limit: '15' });
    if (statusF) p.set('status', statusF);
    if (refundF) p.set('refund_status', refundF);
    get(`/api/payments?${p}`).then(d => { setRows(d.rows); setMeta(d); }).catch(e => setErr(e.message)).finally(() => setLoading(false));
  };
  useEffect(load, [page, statusF, refundF]);
  useEffect(() => {
    if (isMaster) get('/api/clients').then(setClients).catch(() => {});
    get('/api/settings').then(s => setGateway(s.payment_gateway || 'disabled')).catch(() => {});
    get('/api/orders?limit=100').then(d => setOrderOptions(d.rows || [])).catch(() => {});
  }, [isMaster]);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(''), 3000); return () => clearTimeout(t); } }, [toast]);

  const save = async (e) => {
    e.preventDefault(); setErr('');
    try {
      const payload = { ...form, amount: Number(form.amount) };
      if (payload.client_id) payload.client_id = Number(payload.client_id);
      if (payload.order_id) payload.order_id = Number(payload.order_id); else delete payload.order_id;
      await post('/api/payments', payload);
      setOpen(false); setToast('Payment recorded'); load();
    } catch (ex) { setErr(ex.message); }
  };
  const setRefund = async (p, refund_status) => {
    try { await put(`/api/payments/${p.id}/refund`, { refund_status }); setToast(`Refund → ${refund_status}`); load(); }
    catch (e) { setErr(e.message); }
  };
  const total = rows.filter(r => r.status === 'Paid').reduce((s, r) => s + r.amount, 0);

  return (
    <div>
      <div className="page-head">
        <div><h2>Payments</h2><div className="sub"><span className="gold-rule"/> Manual payment records, references & refund tracking</div></div>
        {can('payments:update') && <button className="btn btn-gold" onClick={() => setOpen(true)}><Plus size={16}/> Record Payment</button>}
      </div>
      {gateway === 'disabled' && (
        <div className="card" style={{ marginBottom: 12, borderColor: '#3A3320', background: 'linear-gradient(135deg,#1E1B12,#141310)', fontSize: 12.5, color: '#D8D2C2' }}>
          ⚠️ <b>Payment gateway is not connected.</b> Records below are entered manually by staff. Gateway integration (M-Pesa/Card APIs) activates automatically once valid provider credentials are configured in System → Settings. No transaction is ever simulated.
        </div>
      )}
      {err && <div className="card" style={{ marginBottom: 12, borderColor: '#5B1F24', color: '#FCA5A5' }}>{err}</div>}
      <div className="toolbar">
        <select className="input" value={statusF} onChange={e => { setStatusF(e.target.value); setPage(1); }}>
          <option value="">All statuses</option><option>Paid</option><option>Pending</option><option>Failed</option>
        </select>
        <select className="input" value={refundF} onChange={e => { setRefundF(e.target.value); setPage(1); }}>
          <option value="">Any refund state</option><option value="none">No refund</option><option value="requested">Refund requested</option><option value="refunded">Refunded</option>
        </select>
        <div className="spacer"/>
        <span style={{ color: 'var(--muted)', fontSize: 12.5 }}>{meta.total} records · {fmtKSh(total)} collected (current page)</span>
      </div>
      <div className="table-wrap">
        {loading ? <Spinner/> : rows.length === 0 ? <Empty message="No payment records match."/> : (
          <table>
            <thead><tr><th>ID</th>{isMaster && <th>Client</th>}<th>Order</th><th>Amount</th><th>Method</th><th>Reference</th><th>Status</th><th>Refund</th><th>Date</th>{can('payments:update') && <th>Actions</th>}</tr></thead>
            <tbody>
              {rows.map(p => (
                <tr key={p.id}>
                  <td><b>#PAY-{p.id}</b></td>
                  {isMaster && <td>{p.client_name}</td>}
                  <td>{p.order_ref ? `#${p.order_ref}` : '—'}</td>
                  <td><b>{fmtKSh(p.amount)}</b></td>
                  <td>{p.method}</td>
                  <td style={{ fontSize: 12, color: 'var(--muted)' }}>{p.transaction_ref || '—'}<div style={{ fontSize: 10.5 }}>{p.gateway}</div></td>
                  <td><StatusPill value={p.status}/></td>
                  <td><StatusPill value={p.refund_status === 'none' ? '—' : p.refund_status}/></td>
                  <td style={{ fontSize: 12, color: 'var(--muted)' }}>{p.created_at}</td>
                  {can('payments:update') && (
                    <td><div style={{ display: 'flex', gap: 6 }}>
                      {p.refund_status === 'none' && p.status === 'Paid' && <button className="btn btn-sm" onClick={() => setRefund(p, 'requested')}><RotateCcw size={13}/> Request</button>}
                      {p.refund_status === 'requested' && <button className="btn btn-sm btn-danger" onClick={() => setRefund(p, 'refunded')}>Mark refunded</button>}
                      {p.refund_status === 'refunded' && <button className="btn btn-sm" onClick={() => setRefund(p, 'none')}>Undo</button>}
                    </div></td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Pagination page={meta.page} limit={meta.limit} total={meta.total} onPage={setPage}/>
      {open && (
        <div className="modal-back" onClick={() => setOpen(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><h3>Record Payment</h3><button className="btn btn-sm" onClick={() => setOpen(false)}><X size={15}/></button></div>
            <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 0 }}>Manual record of an offline/received payment. Do not enter transactions that did not occur.</p>
            <form onSubmit={save}>
              <div className="form-grid">
                {isMaster && <div className="field full"><label>Client *</label>
                  <select className="input" required value={form.client_id} onChange={e => setForm({ ...form, client_id: e.target.value })}>
                    <option value="">Select client…</option>{clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select></div>}
                <div className="field"><label>Amount (KSh) *</label><input className="input" type="number" min="1" required value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })}/></div>
                <div className="field"><label>Method</label>
                  <select className="input" value={form.method} onChange={e => setForm({ ...form, method: e.target.value })}><option>M-Pesa</option><option>Card</option><option>Bank</option><option>Cash</option></select>
                </div>
                <div className="field"><label>Status</label>
                  <select className="input" value={form.status} onChange={e => setForm({ ...form, status: e.target.value })}><option>Paid</option><option>Pending</option><option>Failed</option></select>
                </div>
                <div className="field"><label>Transaction reference (optional)</label><input className="input" value={form.transaction_ref} onChange={e => setForm({ ...form, transaction_ref: e.target.value })} placeholder="e.g. MPESA-XF82K1"/></div>
                <div className="field full"><label>Link to order (optional)</label>
                  <select className="input" value={form.order_id} onChange={e => setForm({ ...form, order_id: e.target.value })}>
                    <option value="">No linked order</option>
                    {orderOptions.map(o => <option key={o.id} value={o.id}>#{o.ref} · {o.customer_name} · {fmtKSh(o.total)} · {o.status}</option>)}
                  </select>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16 }}>
                <button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button>
                <button className="btn btn-gold">Record</button>
              </div>
            </form>
          </div>
        </div>
      )}
      <Toast message={toast}/>
    </div>
  );
}

// ---------------- BOOKINGS (service businesses) ----------------
export function BookingsPage() {
  const { isMaster, can } = useAuth();
  const canUpdate = can('bookings:update');
  const [rows, setRows] = useState([]);
  const [clients, setClients] = useState([]);
  const [statusF, setStatusF] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ client_id: '', customer_name: '', customer_contact: '', service: '', scheduled_at: '', notes: '' });
  const [confirm, setConfirm] = useState(null);
  const BOOKING_STATUSES = ['Pending','Confirmed','Completed','Cancelled'];

  const load = () => {
    setLoading(true);
    get(`/api/bookings${statusF ? `?status=${encodeURIComponent(statusF)}` : ''}`).then(setRows).catch(e => setErr(e.message)).finally(() => setLoading(false));
  };
  useEffect(load, [statusF]);
  useEffect(() => { if (isMaster) get('/api/clients').then(setClients).catch(() => {}); }, [isMaster]);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(''), 3000); return () => clearTimeout(t); } }, [toast]);

  const save = async (e) => {
    e.preventDefault(); setErr('');
    try {
      const payload = { ...form };
      if (payload.client_id) payload.client_id = Number(payload.client_id);
      payload.scheduled_at = new Date(payload.scheduled_at).toISOString();
      await post('/api/bookings', payload);
      setOpen(false); setToast('Booking created'); load();
    } catch (ex) { setErr(ex.message); }
  };
  const update = async (b, patch) => {
    try { await put(`/api/bookings/${b.id}`, patch); setToast('Booking updated'); load(); }
    catch (e) { setErr(e.message); }
  };
  const remove = async () => {
    try { await del(`/api/bookings/${confirm.id}`); setToast('Booking deleted'); } catch (e) { setErr(e.message); }
    setConfirm(null); load();
  };

  return (
    <div>
      <div className="page-head">
        <div><h2>Bookings</h2><div className="sub"><span className="gold-rule"/> Appointments & services scheduling</div></div>
        {canUpdate && <button className="btn btn-gold" onClick={() => setOpen(true)}><Plus size={16}/> New Booking</button>}
      </div>
      {err && <div className="card" style={{ marginBottom: 12, borderColor: '#5B1F24', color: '#FCA5A5' }}>{err}</div>}
      <div className="toolbar">
        <select className="input" value={statusF} onChange={e => setStatusF(e.target.value)}>
          <option value="">All statuses</option>{BOOKING_STATUSES.map(s => <option key={s}>{s}</option>)}
        </select>
        <div className="spacer"/><span style={{ color: 'var(--muted)', fontSize: 12.5 }}>{rows.length} bookings</span>
      </div>
      <div className="table-wrap">
        {loading ? <Spinner/> : rows.length === 0 ? <Empty message="No bookings found." action={<button className="btn btn-gold btn-sm" onClick={() => setOpen(true)}>New Booking</button>}/> : (
          <table>
            <thead><tr><th>When</th><th>Customer</th><th>Service</th>{isMaster && <th>Client</th>}<th>Status</th><th>Notes</th><th>Actions</th></tr></thead>
            <tbody>
              {rows.map(b => (
                <tr key={b.id}>
                  <td><b>{String(b.scheduled_at).replace('T', ' ').slice(0, 16)}</b></td>
                  <td>{b.customer_name}<div style={{ fontSize: 11, color: 'var(--muted)' }}>{b.customer_contact}</div></td>
                  <td>{b.service}</td>
                  {isMaster && <td>{b.client_name}</td>}
                  <td>
                    {canUpdate ? (
                      <select className="input" style={{ padding: '5px 8px', fontSize: 12 }} value={b.status} onChange={e => update(b, { status: e.target.value })}>
                        {BOOKING_STATUSES.map(s => <option key={s}>{s}</option>)}
                      </select>
                    ) : <StatusPill value={b.status}/>}
                  </td>
                  <td style={{ fontSize: 12, color: 'var(--muted)', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.notes || '—'}</td>
                  <td>{canUpdate && <button className="btn btn-sm btn-danger" onClick={() => setConfirm(b)}><Trash2 size={13}/></button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {open && (
        <div className="modal-back" onClick={() => setOpen(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><h3>New Booking</h3><button className="btn btn-sm" onClick={() => setOpen(false)}><X size={15}/></button></div>
            <form onSubmit={save}>
              <div className="form-grid">
                {isMaster && <div className="field full"><label>Client *</label>
                  <select className="input" required value={form.client_id} onChange={e => setForm({ ...form, client_id: e.target.value })}>
                    <option value="">Select client…</option>{clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select></div>}
                <div className="field"><label>Customer *</label><input className="input" required value={form.customer_name} onChange={e => setForm({ ...form, customer_name: e.target.value })}/></div>
                <div className="field"><label>Contact</label><input className="input" value={form.customer_contact} onChange={e => setForm({ ...form, customer_contact: e.target.value })}/></div>
                <div className="field"><label>Service *</label><input className="input" required value={form.service} onChange={e => setForm({ ...form, service: e.target.value })} placeholder="Consultation"/></div>
                <div className="field"><label>Date & time *</label><input className="input" type="datetime-local" required value={form.scheduled_at} onChange={e => setForm({ ...form, scheduled_at: e.target.value })}/></div>
                <div className="field full"><label>Notes</label><textarea className="input" rows={2} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })}/></div>
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16 }}>
                <button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button>
                <button className="btn btn-gold">Create Booking</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog open={!!confirm} title="Delete booking?" message={`Booking for ${confirm?.customer_name} (${confirm?.service}) will be removed.`}
        confirmLabel="Delete" onCancel={() => setConfirm(null)} onConfirm={remove}/>
      <Toast message={toast}/>
    </div>
  );
}
