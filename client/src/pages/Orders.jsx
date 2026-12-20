import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Plus, Trash2, X, Eye, Search, RotateCcw, PackageCheck, Bike, Store, Pencil } from 'lucide-react';
import { get, post, put, del, fmtKSh } from '../api';
import { useAuth } from '../AuthContext';
import { Spinner, ErrorBox, Empty, StatusPill, ConfirmDialog, Pagination, Tabs, Toast } from '../components/ui';

const STATUSES = ['Pending','Confirmed','Processing','Ready for Pickup','Out for Delivery','Completed','Cancelled'];
const emptyForm = { client_id: '', customer_name: '', customer_email: '', fulfillment: 'pickup', address: '', scheduled_for: '', website_id: '', items: [{ name: '', qty: 1, price: '' }] };

export default function Orders() {
  const { isMaster, can } = useAuth();
  const [data, setData] = useState({ rows: [], total: 0, page: 1, limit: 25 });
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [fulfillment, setFulfillment] = useState('');
  const [q, setQ] = useState(() => new URLSearchParams(window.location.search).get('q') || '');
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [detail, setDetail] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [edit, setEdit] = useState(null); // edit form for PUT /api/orders/:id
  const [websites, setWebsites] = useState([]);
  const loc = useLocation();
  const firstQ = useRef(true);

  const load = () => {
    setLoading(true); setErr('');
    const params = new URLSearchParams({ page: String(page), limit: '25' });
    if (statusFilter) params.set('status', statusFilter);
    if (fulfillment) params.set('fulfillment', fulfillment);
    if (q) params.set('q', q);
    get(`/api/orders?${params}`).then(setData).catch(e => setErr(e.message)).finally(() => setLoading(false));
  };
  useEffect(load, [page, statusFilter, fulfillment]);
  // debounce search; skip the initial mount (the [page] effect already loaded once)
  useEffect(() => {
    if (firstQ.current) { firstQ.current = false; return; }
    const t = setTimeout(() => { setPage(1); load(); }, 350);
    return () => clearTimeout(t);
  }, [q]);
  // accept ?q= from global search
  useEffect(() => {
    const uq = new URLSearchParams(loc.search).get('q') || '';
    if (uq && uq !== q) setQ(uq);
  }, [loc.search]);
  useEffect(() => { get('/api/websites').then(setWebsites).catch(() => {}); }, []);
  useEffect(() => { if (isMaster) get('/api/clients').then(setClients).catch(() => {}); }, [isMaster]);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(''), 3000); return () => clearTimeout(t); } }, [toast]);

  const openDetail = (id) => { get(`/api/orders/${id}`).then(setDetail).catch(e => setErr(e.message)); };
  const openEdit = (o) => setEdit({
    id: o.id, fulfillment: o.fulfillment, address: o.address || '', customer_name: o.customer_name,
    customer_email: o.customer_email || '', scheduled_for: o.scheduled_for || '',
  });
  const saveEdit = async (e) => {
    e.preventDefault(); setErr('');
    try {
      await put(`/api/orders/${edit.id}`, {
        fulfillment: edit.fulfillment, address: edit.address, customer_name: edit.customer_name,
        customer_email: edit.customer_email, scheduled_for: edit.scheduled_for || null,
      });
      setToast('Order updated'); setEdit(null); load(); if (detail?.id === edit.id) openDetail(edit.id);
    } catch (ex) { setErr(ex.message); }
  };
  const updateStatus = async (id, s) => {
    try { await put(`/api/orders/${id}/status`, { status: s }); setToast(`Order → ${s}`); load(); if (detail?.id === id) openDetail(id); }
    catch (e) { setErr(e.message); }
  };
  const remove = async () => {
    try { await del(`/api/orders/${confirm.id}`); setToast('Order deleted'); setConfirm(null); load(); }
    catch (e) { setErr(e.message); setConfirm(null); }
  };

  const setItem = (i, patch) => setForm(f => ({ ...f, items: f.items.map((it, idx) => idx === i ? { ...it, ...patch } : it) }));
  const total = form.items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.price) || 0), 0);
  const save = async (e) => {
    e.preventDefault(); setErr('');
    try {
      const payload = { ...form, items: form.items.filter(it => it.name) };
      if (payload.client_id) payload.client_id = Number(payload.client_id);
      if (payload.website_id) payload.website_id = Number(payload.website_id); else delete payload.website_id;
      if (!payload.customer_name) payload.customer_name = 'Walk-in';
      await post('/api/orders', payload);
      setOpen(false); setForm(emptyForm); setToast('Order created'); load();
    } catch (ex) { setErr(ex.message); }
  };

  return (
    <div>
      <div className="page-head">
        <div><h2>Orders</h2><div className="sub"><span className="gold-rule"/> {isMaster ? 'All client orders' : 'Your business orders'} · pickup & delivery</div></div>
        {can('orders:create') && <button className="btn btn-gold" onClick={() => setOpen(true)}><Plus size={16}/> New Order</button>}
      </div>
      {err && <div className="card" style={{ marginBottom: 12, borderColor: '#5B1F24', color: '#FCA5A5' }}>{err}</div>}

      <Tabs tabs={[{ id: '', label: 'All' }, ...STATUSES.map(s => ({ id: s, label: s }))]} value={statusFilter} onChange={s => { setStatusFilter(s); setPage(1); }}/>

      <div className="toolbar">
        <div className="search" style={{ maxWidth: 280, borderRadius: 10 }}>
          <Search size={15}/>
          <input placeholder="Search ref or customer…" value={q} onChange={e => setQ(e.target.value)}/>
        </div>
        <select className="input" value={fulfillment} onChange={e => { setFulfillment(e.target.value); setPage(1); }}>
          <option value="">Pickup & delivery</option><option value="pickup">Pickup only</option><option value="delivery">Delivery only</option>
        </select>
        <div className="spacer"/>
        <span style={{ color: 'var(--muted)', fontSize: 12.5 }}>{data.total} orders</span>
      </div>

      <div className="table-wrap">
        {loading ? <Spinner/> : data.rows.length === 0 ? <Empty message="No orders match these filters."/> : (
          <table>
            <thead><tr>
              <th>Ref</th>{isMaster && <th>Client</th>}<th>Customer</th><th>Items</th><th>Total</th><th>Fulfillment</th><th>Status</th><th>Date</th><th>Actions</th>
            </tr></thead>
            <tbody>
              {data.rows.map(o => (
                <tr key={o.id}>
                  <td><b>#{o.ref}</b></td>
                  {isMaster && <td>{o.client_name}</td>}
                  <td>{o.customer_name}<div style={{ fontSize: 11, color: 'var(--muted)' }}>{o.customer_email}</div></td>
                  <td>{o.items_count ?? '—'}</td>
                  <td>{fmtKSh(o.total)}</td>
                  <td><span className={`status-pill ${o.fulfillment === 'delivery' ? 'processing' : ''}`}>{o.fulfillment === 'delivery' ? '🚚 Delivery' : '🏪 Pickup'}</span></td>
                  <td>
                    {can('orders:update') ? (
                      <select className="input" style={{ padding: '5px 8px', fontSize: 12, minWidth: 140 }} value={o.status} onChange={e => updateStatus(o.id, e.target.value)}>
                        {STATUSES.map(s => <option key={s}>{s}</option>)}
                      </select>
                    ) : <StatusPill value={o.status}/>}
                  </td>
                  <td style={{ fontSize: 12, color: 'var(--muted)' }}>{o.created_at}</td>
                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="btn btn-sm" onClick={() => openDetail(o.id)} title="View details & history"><Eye size={13}/> View</button>
                      {can('orders:delete') && <button className="btn btn-sm btn-danger" onClick={() => setConfirm(o)}><Trash2 size={13}/></button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <Pagination page={data.page} limit={data.limit} total={data.total} onPage={setPage}/>

      {/* edit modal (fulfilment / schedule / customer details) */}
      {edit && (
        <div className="modal-back" onClick={() => setEdit(null)}>
          <div className="modal" style={{ maxWidth: 560 }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><h3>Edit Order #{edit.id}</h3><button className="btn btn-sm" onClick={() => setEdit(null)}><X size={15}/></button></div>
            <form onSubmit={saveEdit}>
              <div className="form-grid">
                <div className="field"><label>Customer name *</label><input className="input" required value={edit.customer_name} onChange={e => setEdit({ ...edit, customer_name: e.target.value })}/></div>
                <div className="field"><label>Customer email</label><input className="input" type="email" value={edit.customer_email} onChange={e => setEdit({ ...edit, customer_email: e.target.value })}/></div>
                <div className="field"><label>Fulfilment</label>
                  <select className="input" value={edit.fulfillment} onChange={e => setEdit({ ...edit, fulfillment: e.target.value })}>
                    <option value="pickup">Pickup</option><option value="delivery">Delivery</option>
                  </select>
                </div>
                <div className="field"><label>Schedule</label><input className="input" type="datetime-local" value={edit.scheduled_for ? String(edit.scheduled_for).replace(' ', 'T').slice(0, 16) : ''} onChange={e => setEdit({ ...edit, scheduled_for: e.target.value ? new Date(e.target.value).toISOString() : '' })}/></div>
                {edit.fulfillment === 'delivery' && (
                  <div className="field full"><label>Delivery address</label><input className="input" value={edit.address} onChange={e => setEdit({ ...edit, address: e.target.value })} placeholder="Street, City"/></div>
                )}
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16 }}>
                <button type="button" className="btn" onClick={() => setEdit(null)}>Cancel</button>
                <button className="btn btn-gold">Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* create modal */}
      {open && (
        <div className="modal-back" onClick={() => setOpen(false)}>
          <div className="modal" style={{ maxWidth: 640 }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><h3>New Order</h3><button className="btn btn-sm" onClick={() => setOpen(false)}><X size={15}/></button></div>
            <form onSubmit={save}>
              <div className="form-grid">
                {isMaster && (
                  <div className="field full"><label>Client *</label>
                    <select className="input" required value={form.client_id} onChange={e => setForm({ ...form, client_id: e.target.value })}>
                      <option value="">Select client…</option>{clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  </div>
                )}
                <div className="field"><label>Customer name *</label><input className="input" required value={form.customer_name} onChange={e => setForm({ ...form, customer_name: e.target.value })}/></div>
                <div className="field"><label>Customer email</label><input className="input" type="email" value={form.customer_email} onChange={e => setForm({ ...form, customer_email: e.target.value })}/></div>
                {websites.length > 1 && (
                  <div className="field"><label>Website</label>
                    <select className="input" value={form.website_id} onChange={e => setForm({ ...form, website_id: e.target.value })}>
                      <option value="">Auto (first website)</option>
                      {websites.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                    </select>
                  </div>
                )}
                <div className="field"><label>Fulfilment</label>
                  <select className="input" value={form.fulfillment} onChange={e => setForm({ ...form, fulfillment: e.target.value })}>
                    <option value="pickup">Pickup</option><option value="delivery">Delivery</option>
                  </select>
                </div>
                <div className="field"><label>Schedule (optional)</label><input className="input" type="datetime-local" value={form.scheduled_for} onChange={e => setForm({ ...form, scheduled_for: e.target.value ? new Date(e.target.value).toISOString() : '' })}/></div>
                {form.fulfillment === 'delivery' && (
                  <div className="field full"><label>Delivery address</label><input className="input" value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} placeholder="Street, City"/></div>
                )}
                <div className="field full">
                  <label>Items *</label>
                  {form.items.map((it, i) => (
                    <div key={i} className="item-row">
                      <input className="input" placeholder="Item name" required value={it.name} onChange={e => setItem(i, { name: e.target.value })} style={{ flex: 2 }}/>
                      <input className="input" type="number" min="1" placeholder="Qty" required value={it.qty} onChange={e => setItem(i, { qty: e.target.value })} style={{ width: 80 }}/>
                      <input className="input" type="number" min="0" placeholder="Price" required value={it.price} onChange={e => setItem(i, { price: e.target.value })} style={{ width: 110 }}/>
                      <button type="button" className="btn btn-sm btn-danger" disabled={form.items.length === 1} onClick={() => setForm(f => ({ ...f, items: f.items.filter((_, idx) => idx !== i) }))}><Trash2 size={13}/></button>
                    </div>
                  ))}
                  <button type="button" className="btn btn-sm" style={{ marginTop: 8 }} onClick={() => setForm(f => ({ ...f, items: [...f.items, { name: '', qty: 1, price: '' }] }))}><Plus size={13}/> Add item</button>
                  <div style={{ marginTop: 8, fontWeight: 800 }}>Total: {fmtKSh(total)} <span style={{ color: 'var(--muted)', fontWeight: 400, fontSize: 11.5 }}>(computed server-side from items)</span></div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16 }}>
                <button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button>
                <button className="btn btn-gold">Create Order</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* detail modal */}
      {detail && (
        <div className="modal-back" onClick={() => setDetail(null)}>
          <div className="modal" style={{ maxWidth: 680 }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3>Order #{detail.ref}</h3>
              <button className="btn btn-sm" onClick={() => setDetail(null)}><X size={15}/></button>
            </div>
            <div className="detail-grid">
              <div><label>Customer</label><b>{detail.customer_name}</b><div style={{ fontSize: 12, color: 'var(--muted)' }}>{detail.customer_email}</div></div>
              <div><label>Status</label><StatusPill value={detail.status}/></div>
              <div><label>Fulfilment</label>{detail.fulfillment === 'delivery' ? '🚚 Delivery' : '🏪 Pickup'}{detail.address ? <div style={{ fontSize: 12, color: 'var(--muted)' }}>{detail.address}</div> : null}</div>
              <div><label>Total</label><b>{fmtKSh(detail.total)}</b></div>
              <div><label>Placed</label><span style={{ fontSize: 13 }}>{detail.created_at}</span></div>
              {detail.scheduled_for && <div><label>Scheduled</label><span style={{ fontSize: 13 }}>{detail.scheduled_for}</span></div>}
            </div>

            <h4 style={{ margin: '16px 0 8px' }}>Items</h4>
            <div className="table-wrap"><table>
              <thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Subtotal</th></tr></thead>
              <tbody>{detail.items.map(it => (
                <tr key={it.id}><td>{it.name}</td><td>{it.qty}</td><td>{fmtKSh(it.price)}</td><td>{fmtKSh(it.qty * it.price)}</td></tr>
              ))}</tbody>
            </table></div>

            <h4 style={{ margin: '16px 0 8px' }}>History</h4>
            <div className="timeline">
              {detail.history.map(h => (
                <div className="tl-item" key={h.id}>
                  <div className="tl-dot"/>
                  <div><b>{h.to_status}</b> {h.from_status ? <span style={{ color: 'var(--muted)', fontSize: 12 }}>(from {h.from_status})</span> : null}
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>{h.note} · {h.user_name || 'System'} · {h.created_at}</div>
                  </div>
                </div>
              ))}
            </div>

            {detail.payments?.length > 0 && <>
              <h4 style={{ margin: '16px 0 8px' }}>Payments</h4>
              {detail.payments.map(p => (
                <div key={p.id} style={{ display: 'flex', gap: 12, alignItems: 'center', fontSize: 13, padding: '6px 0', borderBottom: '1px solid #1F1F24' }}>
                  <b>{fmtKSh(p.amount)}</b><span>{p.method}</span><StatusPill value={p.status}/><span style={{ color: 'var(--muted)', fontSize: 12 }}>{p.transaction_ref || 'no ref'}</span>
                </div>
              ))}
            </>}

            {can('orders:update') && (
              <div style={{ display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
                <button className="btn btn-sm" onClick={() => { openEdit(detail); }}><Pencil size={13}/> Edit order</button>
                {STATUSES.filter(s => s !== detail.status && s !== 'Cancelled' && s !== 'Completed').map(s => (
                  <button key={s} className="btn btn-sm" onClick={() => updateStatus(detail.id, s)}>
                    {s === 'Ready for Pickup' ? <PackageCheck size={13}/> : s === 'Out for Delivery' ? <Bike size={13}/> : s === 'Confirmed' ? <Store size={13}/> : <RotateCcw size={13}/>} {s}
                  </button>
                ))}
                <button className="btn btn-sm btn-danger" onClick={() => updateStatus(detail.id, 'Cancelled')}>Cancel order</button>
                {detail.status !== 'Completed' && <button className="btn btn-sm" style={{ borderColor: '#166534', color: '#86EFAC' }} onClick={() => updateStatus(detail.id, 'Completed')}>Mark completed</button>}
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog open={!!confirm} title="Delete order?"
        message={`Order #${confirm?.ref} and its items/history will be permanently deleted. This cannot be undone.`}
        confirmLabel="Delete" onCancel={() => setConfirm(null)} onConfirm={remove}/>
      <Toast message={toast}/>
    </div>
  );
}
