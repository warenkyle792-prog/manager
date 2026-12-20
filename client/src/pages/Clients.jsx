import { useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, Ban, CheckCircle, X } from 'lucide-react';
import { get, post, put, del, fmtKSh } from '../api';
import { useAuth } from '../AuthContext';

const MODULES = ['orders','products','customers','payments','reports','settings'];
const empty = { name:'', domain:'', business_type:'Bakery', plan:'Starter', contact_email:'', phone:'', modules:['orders','products','customers','payments','reports','settings'], owner_name:'', owner_email:'', owner_password:'' };

export default function Clients() {
  const { isMaster, user } = useAuth();
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(empty);
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');

  // NOTE: block body so the effect never receives a Promise as cleanup.
  const load = () => { get('/api/clients').then(setRows).catch(e=>setErr(e.message)); };
  useEffect(load, []);
  useEffect(()=>{ if(toast){ const t=setTimeout(()=>setToast(''),3000); return ()=>clearTimeout(t);} },[toast]);

  const openNew = () => { setEditing(null); setForm(empty); setErr(''); setOpen(true); };
  const openEdit = (c) => { setEditing(c); setForm({ ...c, modules: JSON.parse(c.modules||'[]'), owner_name:'', owner_email:'', owner_password:'' }); setErr(''); setOpen(true); };

  const save = async (e) => {
    e.preventDefault(); setErr('');
    try {
      if (editing) { await put(`/api/clients/${editing.id}`, form); setToast('Client updated'); }
      else { await post('/api/clients', form); setToast('Client created with website + owner account'); }
      setOpen(false); load();
    } catch(ex){ setErr(ex.message); }
  };
  const act = async (fn, msg) => { try { await fn(); setToast(msg); load(); } catch(ex){ setErr(ex.message); } };

  return (
    <div>
      <div className="page-head"><div><h2>Clients</h2><div className="sub"><span className="gold-rule"/> Manage all VELCOR client businesses</div></div>
        {isMaster && <button className="btn btn-gold" onClick={openNew}><Plus size={16}/> Add Client</button>}
      </div>
      {err && <div className="card" style={{marginBottom:12,borderColor:'#7F1D1D'}}>{err}</div>}
      <div className="toolbar">
        <input className="input" placeholder="Search clients…" value={q} onChange={e=>setQ(e.target.value)} style={{minWidth:240}}/>
        <select className="input" value={status} onChange={e=>setStatus(e.target.value)}><option value="">All statuses</option><option>Active</option><option>Pending</option><option>Suspended</option></select>
        <div className="spacer"/><span style={{color:'var(--muted)',fontSize:12}}>{rows.length} clients</span>
      </div>
      <div className="table-wrap"><table>
        <thead><tr><th>Client</th><th>Domain</th><th>Business</th><th>Plan</th><th>Status</th><th>Modules</th><th>Contact</th><th>Actions</th></tr></thead>
        <tbody>
          {rows.filter(r=>(!q||r.name.toLowerCase().includes(q.toLowerCase())||r.domain.toLowerCase().includes(q.toLowerCase()))&&(!status||r.status===status)).map(c=>(
            <tr key={c.id}>
              <td><b>{c.name}</b><div style={{fontSize:11,color:'var(--muted)'}}>#{c.id} · {c.slug}</div></td>
              <td>{c.domain}</td><td>{c.business_type}</td><td>{c.plan}</td>
              <td><span className={`status-pill ${c.status.toLowerCase()}`}>{c.status}</span></td>
              <td style={{fontSize:11.5,color:'var(--muted)'}}>{JSON.parse(c.modules||'[]').join(', ')}</td>
              <td style={{fontSize:12.5}}>{c.contact_email}<div style={{color:'var(--muted)',fontSize:11.5}}>{c.phone}</div></td>
              <td><div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
                <button className="btn btn-sm" onClick={()=>openEdit(c)}><Pencil size={13}/> Edit</button>
                {isMaster && c.status!=='Suspended' && <button className="btn btn-sm btn-danger" onClick={()=>act(()=>post(`/api/clients/${c.id}/suspend`,{}),'Client suspended')}><Ban size={13}/> Suspend</button>}
                {isMaster && c.status==='Suspended' && <button className="btn btn-sm" onClick={()=>act(()=>post(`/api/clients/${c.id}/reactivate`,{}),'Client reactivated')}><CheckCircle size={13}/> Reactivate</button>}
                {isMaster && <button className="btn btn-sm btn-danger" onClick={()=>act(()=>del(`/api/clients/${c.id}`),'Client deleted')}><Trash2 size={13}/></button>}
              </div></td>
            </tr>
          ))}
          {rows.length===0 && <tr><td colSpan={8}><div className="empty">No clients found. {isMaster && 'Add your first client to get started.'}</div></td></tr>}
        </tbody>
      </table></div>

      {open && (
        <div className="modal-back" onClick={()=>setOpen(false)}>
          <div className="modal" onClick={e=>e.stopPropagation()}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}><h3>{editing?'Edit Client':'Add New Client'}</h3><button className="btn btn-sm" onClick={()=>setOpen(false)}><X size={15}/></button></div>
            {err && <div style={{color:'#FCA5A5',marginBottom:10,fontSize:13}}>{err}</div>}
            <form onSubmit={save}>
              <div className="form-grid">
                <div className="field"><label>Business name *</label><input className="input" required value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></div>
                <div className="field"><label>Domain *</label><input className="input" required value={form.domain} onChange={e=>setForm({...form,domain:e.target.value})} placeholder="bakery.velcor.com"/></div>
                <div className="field"><label>Business type</label><select className="input" value={form.business_type} onChange={e=>setForm({...form,business_type:e.target.value})}>{['Bakery','Restaurant','Retail','Travel','Events','Fitness','Pharmacy','Beauty','Logistics','Education','Real Estate','Café','Services'].map(b=><option key={b}>{b}</option>)}</select></div>
                <div className="field"><label>Plan</label><select className="input" value={form.plan} onChange={e=>setForm({...form,plan:e.target.value})}><option>Starter</option><option>Growth</option><option>Scale</option></select></div>
                <div className="field"><label>Contact email *</label><input className="input" required type="email" value={form.contact_email} onChange={e=>setForm({...form,contact_email:e.target.value})}/></div>
                <div className="field"><label>Phone</label><input className="input" value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})}/></div>
                <div className="field full"><label>Enabled modules (configurable per business)</label>
                  <div className="checks">{MODULES.map(m=>(
                    <label className="check" key={m}><input type="checkbox" checked={form.modules.includes(m)} onChange={e=>setForm({...form,modules:e.target.checked?[...form.modules,m]:form.modules.filter(x=>x!==m)})}/>{m}</label>
                  ))}</div>
                </div>
                {!editing && <>
                  <div className="field"><label>Owner name</label><input className="input" value={form.owner_name} onChange={e=>setForm({...form,owner_name:e.target.value})}/></div>
                  <div className="field"><label>Owner email</label><input className="input" type="email" value={form.owner_email} onChange={e=>setForm({...form,owner_email:e.target.value})}/></div>
                  <div className="field full"><label>Owner password (min 8)</label><input className="input" type="password" value={form.owner_password} onChange={e=>setForm({...form,owner_password:e.target.value})} placeholder="Creates CLIENT_OWNER login"/></div>
                </>}
              </div>
              <div style={{display:'flex',gap:10,justifyContent:'flex-end',marginTop:18}}>
                <button type="button" className="btn" onClick={()=>setOpen(false)}>Cancel</button>
                <button className="btn btn-gold" type="submit">{editing?'Save Changes':'Create Client'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
      {toast && <div className="toast">✅ {toast}</div>}
    </div>
  );
}
