import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, Mail, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../AuthContext';
import { post } from '../api';

export default function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState(import.meta.env.DEV ? 'admin@velcor.com' : '');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState('login'); // login | forgot | reset
  const [token, setToken] = useState('');
  const [msg, setMsg] = useState('');

  const submit = async (e) => {
    e.preventDefault(); setErr(''); setMsg(''); setBusy(true);
    try {
      if (mode === 'login') { await login(email, password); nav('/'); }
      else if (mode === 'forgot') {
        const d = await post('/api/auth/forgot', { email });
        if (d.dev_token) { setMsg('Dev mode: reset token generated — enter it below with your new password.'); setMode('reset'); setToken(d.dev_token); }
        else setMsg(d.message || 'Check your email for a reset link.');
      } else {
        await post('/api/auth/reset', { token, password });
        setMsg('Password reset successful. You can now sign in.'); setMode('login');
      }
    } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  };

  return (
    <div className="login-wrap">
      <div className="login-card">
        <div className="brand-mark">V</div>
        <h1 style={{ margin: '14px 0 2px', fontSize: 24, letterSpacing: 3 }}>VELCOR</h1>
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 12.5 }}>Build · Manage · Grow — Admin System</p>

        <div style={{ display: 'flex', gap: 8, margin: '20px 0' }}>
          {[['login','Sign In'],['forgot','Forgot Password']].map(([m, label]) => (
            <button key={m} className={`btn btn-sm ${mode===m || (mode==='reset'&&m==='forgot')?'btn-gold':''}`} style={{ flex: 1 }}
              onClick={() => { setMode(m); setErr(''); setMsg(''); }}>{label}</button>
          ))}
        </div>

        {err && <div style={{ background:'#2A1215', border:'1px solid #5B1F24', color:'#FCA5A5', borderRadius:10, padding:'10px 12px', fontSize:13, marginBottom:12 }}>{err}</div>}
        {msg && <div style={{ background:'#0F2A18', border:'1px solid #166534', color:'#86EFAC', borderRadius:10, padding:'10px 12px', fontSize:13, marginBottom:12 }}>{msg}</div>}

        <form onSubmit={submit}>
          <div className="field" style={{ marginBottom: 12 }}>
            <label>Email address</label>
            <div style={{ position:'relative' }}>
              <Mail size={15} style={{ position:'absolute', left:12, top:11, color:'var(--muted)' }}/>
              <input className="input" style={{ width:'100%', paddingLeft:36 }} type="email" required autoFocus
                value={email} onChange={e=>setEmail(e.target.value)} placeholder="admin@velcor.com"/>
            </div>
          </div>
          {mode !== 'forgot' && (
            <div className="field" style={{ marginBottom: 14 }}>
              <label>{mode==='reset' ? 'New password (min 8)' : 'Password'}</label>
              <div style={{ position:'relative' }}>
                <Lock size={15} style={{ position:'absolute', left:12, top:11, color:'var(--muted)' }}/>
                <input className="input" style={{ width:'100%', paddingLeft:36, paddingRight:40 }} type={show?'text':'password'} required
                  value={password} onChange={e=>setPassword(e.target.value)}/>
                <button type="button" onClick={()=>setShow(!show)} style={{ position:'absolute', right:10, top:9, background:'none', border:'none', color:'var(--muted)' }}>
                  {show ? <EyeOff size={16}/> : <Eye size={16}/>}
                </button>
              </div>
            </div>
          )}
          {mode === 'reset' && (
            <div className="field" style={{ marginBottom: 14 }}>
              <label>Reset token</label>
              <input className="input" required value={token} onChange={e=>setToken(e.target.value)} placeholder="Paste token"/>
            </div>
          )}
          <button className="btn btn-gold btn-block" disabled={busy} style={{ padding: 12 }}>
            {busy ? <span className="spinner"/> : mode==='login' ? 'Sign In Securely' : mode==='forgot' ? 'Send Reset Link' : 'Reset Password'}
          </button>
        </form>

        {import.meta.env.DEV && (
          <div className="demo-box">
            <b style={{ color:'var(--text)' }}>Demo accounts (development only)</b><br/>
            Super Admin: <code>admin@velcor.com</code> / <code>Admin@123</code><br/>
            VELCOR Staff: <code>staff@velcor.com</code> / <code>Staff@123</code><br/>
            Client Owner: <code>bakery@velcor.com</code> / <code>Client@123</code><br/>
            Client Staff: <code>bakerystaff@velcor.com</code> / <code>Client@123</code><br/>
            <span style={{ fontSize:11 }}>Client logins only see their own business data (tenant isolation).</span>
          </div>
        )}
      </div>
    </div>
  );
}
