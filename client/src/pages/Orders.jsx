import { useEffect, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { get, post, put, del, fmtKSh } from '../api';
import { useAuth } from '../AuthContext';

export default function Orders() {
  const { isMaster } = useAuth();
  const [rows, setRows] = useState([]);
  const [clients, setClients] = useState([]);
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ client_id:'', customer_name:'', customer_email:'', total:'', status:'Pending' });
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const load = () => { get('/api/orders').then(setRows).catch(e=>setErr(e.message)); get('/api/clients').then(setClients).catch(()=>{}); };
  useEffect(load, []);
  useEffect(()=>{ if(toast){ const t=setTimeout(()=>setToast(''),3000); return ()=>clearTimeout(t);} },[toast]);

  const setOrderStatus = async (id, s) => { try { await put(`/api/orders/${id}/status`, { status: s }); setToast(`Order → ${s}`); load(); } catch(e){ setErr(e.message); } };
  const save = async (e) => { e.preventDefault(); setErr(''); try { await post('/api/orders', { ...form, total: Number(form.total), client_id: form.client_id?Number(form.client_id):undefined }); setOpen(false); setToast('Order created'); load(); } catch(ex){ setErr(ex.message); } };

  const counts = { Pending:0, Processing:0, Completed:0, Cancelled:0 };
  rows.forEach(r=>{ if(counts[r.status]!==undefined) counts[r.status]++; });

  return (
    <div>
      <div className="page-head"><div><h2>Orders</h2><div className="sub"><span className="gold-rule"/> {isMaster?'All client orders':'Your business orders'}</div></div>
        <button className="btn btn-gold" onClick={()=>setOpen(true)}><Plus size={16}/> New Order</button></div>
      {err && <div className="card" style={{marginBottom:12,borderColor:'#7F1D1D'}}>{err}</div>}
      <div className="kpi-row">
        {Object.entries(counts).map(([k,v])=><div className="kpi" key={k}><div className="v">{v}</div><div className="l">{k} orders</div></div>)}
      </div>
      <div className="toolbar">
        <input className="input" placeholder="Search ref or customer…" value={q} onChange={e=>setQ(e.target.value)} style={{minWidth:220}}/>
        <select className="input" value={status} onChange={e=>setStatus(e.target.value)}><option value="">All statuses</option><option>Pending</option><option>Processing</option><option>Completed</option><option>Cancelled</option></select>
      </div>
      <div className="table-wrap"><table>
        <thead><tr><th>Ref</th>{isMaster&&<th>Client</th>}<th>Customer</th><th>Total</th><th>Status</th><th>Date</th><th>Actions</th></tr></thead>
        <tbody>
          {rows.filter(r=>(!status||r.status===status)&&(!q||r.ref.toLowerCase().includes(q.toLowerCase())||r.customer_name.toLowerCase().includes(q.toLowerCase()))).map(o=>(
            <tr key={o.id}><td><b>#{o.ref}</b></td>{isMaster&&<td>{o.client_name}</td>}<td>{o.customer_name}<div style={{fontSize:11,color:'var(--muted)'}}>{o.customer_email}</div></td>
              <td>{fmtKSh(o.total)}</td>
              <td><select className="input" style={{padding:'5px 8px',fontSize:12}} value={o.status} onChange={e=>setOrderStatus(o.id,e.target.value)}>{['Pending','Processing','Completed','Cancelled'].map(s=><option key={s}>{s}</option>)}</select></td>
              <td style={{fontSize:12,color:'var(--muted)'}}>{o.created_at}</td>
              <td><button className="btn btn-sm btn-danger" onClick={async()=>{await del(`/api/orders/${o.id}`);load();}}><Trash2 size={13}/></button></td></tr>
          ))}
          {rows.length===0 && <tr><td colSpan={7}><div className="empty">No orders yet.</div></td></tr>}
        </tbody>
      </table></div>
      {open && <div className="modal-back" onClick={()=>setOpen(false)}><div className="modal" onClick={e=>e.stopPropagation()}>
        <div style={{display:'flex',justifyContent:'space-between'}}><h3>New Order</h3><button className="btn btn-sm" onClick={()=>setOpen(false)}><X size={15}/></button></div>
        {err && <div style={{color:'#FCA5A5',marginBottom:10}}>{err}</div>}
        <form onSubmit={save}><div className="form-grid">
          {isMaster && <div className="field full"><label>Client *</label><select className="input" required value={form.client_id} onChange={e=>setForm({...form,client_id:e.target.value})}><option value="">Select client…</option>{clients.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></div>}
          <div className="field"><label>Customer name *</label><input className="input" required value={form.customer_name} onChange={e=>setForm({...form,customer_name:e.target.value})}/></div>
          <div className="field"><label>Customer email</label><input className="input" type="email" value={form.customer_email} onChange={e=>setForm({...form,customer_email:e.target.value})}/></div>
          <div className="field"><label>Total (KSh) *</label><input className="input" required type="number" min="0" value={form.total} onChange={e=>setForm({...form,total:e.target.value})}/></div>
          <div className="field"><label>Status</label><select className="input" value={form.status} onChange={e=>setForm({...form,status:e.target.value})}><option>Pending</option><option>Processing</option><option>Completed</option><option>Cancelled</option></select></div>
        </div><div style={{display:'flex',gap:10,justifyContent:'flex-end',marginTop:16}}><button type="button" className="btn" onClick={()=>setOpen(false)}>Cancel</button><button className="btn btn-gold">Create Order</button></div></form>
      </div></div>}
      {toast && <div className="toast">✅ {toast}</div>}
    </div>
  );
}
