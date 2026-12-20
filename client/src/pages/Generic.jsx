import { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, X } from 'lucide-react';
import { get, post, put, del, fmtKSh, fmtNum } from '../api';
import { useAuth } from '../AuthContext';

// Generic CRUD page used for Websites, Products, Customers, Payments
export function CrudPage({ title, subtitle, endpoint, columns, fields, createLabel, transform }) {
  const { isMaster } = useAuth();
  const [rows, setRows] = useState([]);
  const [clients, setClients] = useState([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({});
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const load = () => {
    get(endpoint).then(d => setRows(Array.isArray(d) ? d : [])).catch(e=>setErr(e.message));
    get('/api/clients').then(d => setClients(Array.isArray(d) ? d : [])).catch(()=>{});
  };
  useEffect(load, []);
  useEffect(()=>{ if(toast){ const t=setTimeout(()=>setToast(''),3000); return ()=>clearTimeout(t);} },[toast]);

  const openNew = () => { setEditing(null); const f={}; fields.forEach(fl=>f[fl.key]=fl.default??''); setForm(f); setErr(''); setOpen(true); };
  const openEdit = (r) => { setEditing(r); const f={}; fields.forEach(fl=>f[fl.key]=r[fl.key]??''); setForm(f); setErr(''); setOpen(true); };
  const save = async (e) => {
    e.preventDefault(); setErr('');
    try {
      const payload = { ...form };
      if (payload.client_id) payload.client_id = Number(payload.client_id);
      fields.forEach(fl=>{ if(fl.type==='number') payload[fl.key]=Number(payload[fl.key]||0); });
      if (editing) await put(`${endpoint}/${editing.id}`, payload); else await post(endpoint, payload);
      setOpen(false); setToast(editing?'Saved':'Created'); load();
    } catch(ex){ setErr(ex.message); }
  };

  return (
    <div>
      <div className="page-head"><div><h2>{title}</h2><div className="sub"><span className="gold-rule"/> {subtitle}</div></div>
        <button className="btn btn-gold" onClick={openNew}><Plus size={16}/> {createLabel}</button></div>
      {err && <div className="card" style={{marginBottom:12,borderColor:'#7F1D1D'}}>{err}</div>}
      <div className="table-wrap"><table>
        <thead><tr>{columns.map(c=><th key={c.key}>{c.label}</th>)}<th>Actions</th></tr></thead>
        <tbody>
          {rows.map(r=>(
            <tr key={r.id}>{columns.map(c=>(
              <td key={c.key}>{c.render ? c.render(r) : (c.key==='price'||c.key==='amount'||c.key==='total_spent' ? fmtKSh(r[c.key]) : c.key==='visitors'||c.key==='revenue' ? fmtNum(r[c.key]) : String(r[c.key]??'—'))}</td>
            ))}
            <td><div style={{display:'flex',gap:6}}>
              <button className="btn btn-sm" onClick={()=>openEdit(r)}><Pencil size={13}/> Edit</button>
              <button className="btn btn-sm btn-danger" onClick={async()=>{try{await del(`${endpoint}/${r.id}`);load();}catch(e){setErr(e.message);}}}><Trash2 size={13}/></button>
            </div></td></tr>
          ))}
          {rows.length===0 && <tr><td colSpan={columns.length+1}><div className="empty">No records yet. Click “{createLabel}” to add one.</div></td></tr>}
        </tbody>
      </table></div>
      {open && <div className="modal-back" onClick={()=>setOpen(false)}><div className="modal" onClick={e=>e.stopPropagation()}>
        <div style={{display:'flex',justifyContent:'space-between'}}><h3>{editing?'Edit':'New'} {title.slice(0,-1)}</h3><button className="btn btn-sm" onClick={()=>setOpen(false)}><X size={15}/></button></div>
        {err && <div style={{color:'#FCA5A5',marginBottom:10}}>{err}</div>}
        <form onSubmit={save}><div className="form-grid">
          {isMaster && fields.some(f=>f.key==='client_id') && (
            <div className="field full"><label>Client *</label><select className="input" required value={form.client_id||''} onChange={e=>setForm({...form,client_id:e.target.value})}><option value="">Select client…</option>{clients.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          )}
          {fields.filter(f=>f.key!=='client_id').map(f=>(
            <div className={`field ${f.full?'full':''}`} key={f.key}><label>{f.label}{f.required?' *':''}</label>
              {f.type==='select' ? (
                <select className="input" required={f.required} value={form[f.key]||''} onChange={e=>setForm({...form,[f.key]:e.target.value})}>{f.options.map(o=><option key={o}>{o}</option>)}</select>
              ) : (
                <input className="input" type={f.type||'text'} required={f.required} value={form[f.key]||''} onChange={e=>setForm({...form,[f.key]:e.target.value})} placeholder={f.placeholder||''}/>
              )}
            </div>
          ))}
        </div><div style={{display:'flex',gap:10,justifyContent:'flex-end',marginTop:16}}><button type="button" className="btn" onClick={()=>setOpen(false)}>Cancel</button><button className="btn btn-gold">{editing?'Save':'Create'}</button></div></form>
      </div></div>}
      {toast && <div className="toast">✅ {toast}</div>}
    </div>
  );
}

export function WebsitesPage() {
  return <CrudPage title="Websites" subtitle="Register and monitor client websites" endpoint="/api/websites" createLabel="Register Website"
    columns={[
      {key:'name',label:'Website',render:r=><><b>{r.name}</b><div style={{fontSize:11,color:'var(--muted)'}}>{r.client_name||''}</div></>},
      {key:'domain',label:'Domain'},
      {key:'status',label:'Status',render:r=><span className={`status-pill ${r.status.toLowerCase()}`}>{r.status}</span>},
      {key:'visitors',label:'Visitors'},
      {key:'revenue',label:'Revenue'},
      {key:'growth',label:'Growth',render:r=><span style={{color:r.growth>=0?'var(--green)':'var(--red)'}}>{r.growth>=0?'↑':'↓'} {Math.abs(r.growth)}%</span>},
    ]}
    fields={[
      {key:'client_id',label:'Client',required:true},
      {key:'name',label:'Website name',required:true},
      {key:'domain',label:'Domain',required:true,placeholder:'shop.velcor.com'},
      {key:'status',label:'Status',type:'select',options:['Online','Pending','Suspended'],default:'Online'},
      {key:'visitors',label:'Visitors',type:'number',default:0},
      {key:'revenue',label:'Revenue (KSh)',type:'number',default:0},
    ]} />;
}

export function ProductsPage() {
  return <CrudPage title="Products" subtitle="Product & inventory management" endpoint="/api/products" createLabel="Add Product"
    columns={[
      {key:'name',label:'Product',render:r=><><b>{r.name}</b><div style={{fontSize:11,color:'var(--muted)'}}>{r.client_name||''}</div></>},
      {key:'sku',label:'SKU'},{key:'category',label:'Category'},{key:'price',label:'Price'},{key:'stock',label:'Stock'},
      {key:'status',label:'Status',render:r=><span className={`status-pill ${r.status.toLowerCase().replace(' ','')}`}>{r.status}</span>},
    ]}
    fields={[
      {key:'client_id',label:'Client',required:true},
      {key:'name',label:'Product name',required:true},
      {key:'sku',label:'SKU',required:true,placeholder:'BK-001'},
      {key:'price',label:'Price (KSh)',type:'number',required:true},
      {key:'stock',label:'Stock',type:'number',default:0},
      {key:'category',label:'Category',default:'General'},
      {key:'status',label:'Status',type:'select',options:['Active','Low Stock','Out of Stock'],default:'Active'},
    ]} />;
}

export function CustomersPage() {
  return <CrudPage title="Customers" subtitle="Customer records per business" endpoint="/api/customers" createLabel="Add Customer"
    columns={[
      {key:'name',label:'Customer',render:r=><><b>{r.name}</b><div style={{fontSize:11,color:'var(--muted)'}}>{r.client_name||''}</div></>},
      {key:'email',label:'Email'},{key:'phone',label:'Phone'},{key:'total_spent',label:'Total Spent'},{key:'orders_count',label:'Orders'},
    ]}
    fields={[
      {key:'client_id',label:'Client',required:true},
      {key:'name',label:'Full name',required:true},
      {key:'email',label:'Email',type:'email',required:true},
      {key:'phone',label:'Phone'},
    ]} />;
}

export function PaymentsPage() {
  return <CrudPage title="Payments" subtitle="Payment records & reconciliation" endpoint="/api/payments" createLabel="Record Payment"
    columns={[
      {key:'id',label:'ID',render:r=><b>#PAY-{r.id}</b>},
      {key:'client_name',label:'Client'},
      {key:'amount',label:'Amount'},
      {key:'method',label:'Method'},
      {key:'status',label:'Status',render:r=><span className={`status-pill ${r.status.toLowerCase()}`}>{r.status}</span>},
      {key:'created_at',label:'Date'},
    ]}
    fields={[
      {key:'client_id',label:'Client',required:true},
      {key:'amount',label:'Amount (KSh)',type:'number',required:true},
      {key:'method',label:'Method',type:'select',options:['M-Pesa','Card','Bank','Cash'],default:'M-Pesa'},
      {key:'status',label:'Status',type:'select',options:['Paid','Pending','Failed'],default:'Paid'},
    ]} />;
}
