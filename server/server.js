// VELCOR Admin API — Express + node:sqlite
// Security: JWT httpOnly cookie, bcrypt, RBAC, tenant isolation, audit logs,
// rate limiting, CSRF double-submit, parameterized queries, lockout.
const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { db, audit, notify, getSetting, setSetting } = require('./db');
require('./seed');

const app = express();
const PORT = process.env.PORT || 3001;
const JWT_SECRET = process.env.JWT_SECRET || 'velcor-dev-secret-change-in-production-32chars!!';
const isProd = process.env.NODE_ENV === 'production';

app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

// CSRF: double-submit cookie
app.use((req, res, next) => {
  if (!req.cookies.velcor_csrf) {
    const t = crypto.randomBytes(24).toString('hex');
    res.cookie('velcor_csrf', t, { httpOnly: false, sameSite: 'lax', secure: isProd });
  }
  next();
});
function csrf(req, res, next) {
  if (['GET','HEAD','OPTIONS'].includes(req.method)) return next();
  // Pre-auth endpoints have no session yet — exempt (rate-limited + credential-checked).
  if (['/api/auth/login','/api/auth/forgot','/api/auth/reset'].includes(req.path)) return next();
  const cookie = req.cookies.velcor_csrf;
  const header = req.headers['x-csrf-token'];
  if (!cookie || !header || cookie !== header) return res.status(403).json({ error: 'CSRF validation failed' });
  next();
}
app.use(csrf);

// Helpers
const MASTER_ROLES = ['SUPER_ADMIN','VELCOR_STAFF'];
const CLIENT_ROLES = ['CLIENT_OWNER','CLIENT_STAFF'];
const isMaster = (u) => MASTER_ROLES.includes(u.role);
const isClient = (u) => CLIENT_ROLES.includes(u.role);
const parseJSON = (s, d) => { try { return JSON.parse(s||''); } catch { return d; } };
const safeUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, client_id: u.client_id, permissions: parseJSON(u.permissions, []), is_active: !!u.is_active, last_login: u.last_login });

function signToken(u) {
  return jwt.sign({ id: u.id, email: u.email, role: u.role, client_id: u.client_id }, JWT_SECRET, { expiresIn: '8h' });
}
function requireAuth(req, res, next) {
  const tok = req.cookies.velcor_token || (req.headers.authorization||'').replace('Bearer ','');
  if (!tok) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const payload = jwt.verify(tok, JWT_SECRET);
    const u = db.prepare('SELECT * FROM users WHERE id=?').get(payload.id);
    if (!u || !u.is_active) return res.status(401).json({ error: 'Account disabled' });
    if (u.locked_until && new Date(u.locked_until) > new Date()) return res.status(423).json({ error: 'Account locked. Try again later.' });
    if (isClient(u)) {
      const c = db.prepare('SELECT * FROM clients WHERE id=?').get(u.client_id);
      if (!c) return res.status(403).json({ error: 'Client not found' });
      if (c.status === 'Suspended') return res.status(403).json({ error: 'Your client account is suspended. Contact VELCOR support.' });
    }
    req.user = u;
    next();
  } catch { return res.status(401).json({ error: 'Invalid or expired session' }); }
}
function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: 'Insufficient permissions' });
    next();
  };
}
function requirePerm(perm) {
  return (req, res, next) => {
    if (req.user.role === 'SUPER_ADMIN' || req.user.role === 'CLIENT_OWNER') return next();
    const perms = parseJSON(req.user.permissions, []);
    if (perms.includes('*') || perms.includes(perm)) return next();
    return res.status(403).json({ error: 'Permission denied: ' + perm });
  };
}
// Tenant scope: returns client_id filter or null for master (all). Client users are ALWAYS scoped.
function scopeClientId(req) {
  if (isClient(req.user)) return req.user.client_id;
  const q = req.query.client_id || req.body?.client_id;
  return q ? Number(q) : null;
}
function assertClientAccess(req, clientId) {
  if (isClient(req.user) && Number(clientId) !== Number(req.user.client_id)) return false;
  return true;
}
const esc = (s) => String(s||'').trim().slice(0, 500);
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e||'');

// ---------- AUTH ----------
const loginLimiter = rateLimit({ windowMs: 15*60*1000, max: 30, message: { error: 'Too many login attempts. Try again in 15 minutes.' } });
app.post('/api/auth/login', loginLimiter, (req, res) => {
  const { email, password } = req.body || {};
  if (!validEmail(email) || !password) return res.status(400).json({ error: 'Email and password are required' });
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(email.toLowerCase());
  if (!u) return res.status(401).json({ error: 'Invalid email or password' });
  if (!u.is_active) return res.status(403).json({ error: 'Account is disabled. Contact administrator.' });
  if (u.locked_until && new Date(u.locked_until) > new Date()) return res.status(423).json({ error: 'Account locked due to failed attempts. Try again later.' });
  if (!bcrypt.compareSync(password, u.password_hash)) {
    const fails = (u.failed_attempts||0) + 1;
    const locked = fails >= 5 ? new Date(Date.now()+15*60*1000).toISOString() : u.locked_until;
    db.prepare('UPDATE users SET failed_attempts=?, locked_until=? WHERE id=?').run(fails, locked, u.id);
    audit(u.id, u.client_id, 'LOGIN_FAILED', `Failed login attempt (${fails})`, req.ip);
    return res.status(401).json({ error: fails >= 5 ? 'Account locked for 15 minutes after 5 failed attempts.' : 'Invalid email or password' });
  }
  db.prepare("UPDATE users SET failed_attempts=0, locked_until=NULL, last_login=datetime('now') WHERE id=?").run(u.id);
  const token = signToken(u);
  res.cookie('velcor_token', token, { httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: 8*60*60*1000 });
  audit(u.id, u.client_id, 'LOGIN', `${u.name} signed in`, req.ip);
  res.json({ user: safeUser(u) });
});
app.post('/api/auth/logout', requireAuth, (req, res) => {
  audit(req.user.id, req.user.client_id, 'LOGOUT', `${req.user.name} signed out`, req.ip);
  res.clearCookie('velcor_token');
  res.json({ ok: true });
});
app.get('/api/auth/me', requireAuth, (req, res) => res.json({ user: safeUser(req.user) }));
app.post('/api/auth/forgot', (req, res) => {
  const { email } = req.body || {};
  if (!validEmail(email)) return res.status(400).json({ error: 'Valid email required' });
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(email.toLowerCase());
  if (u) {
    const token = crypto.randomBytes(32).toString('hex');
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    const exp = new Date(Date.now()+60*60*1000).toISOString();
    db.prepare('UPDATE users SET reset_token_hash=?, reset_expires=? WHERE id=?').run(hash, exp, u.id);
    audit(u.id, u.client_id, 'PASSWORD_RESET_REQUEST', 'Password reset requested', req.ip);
    // In production this is emailed. In dev we return it for testing.
    if (!isProd) return res.json({ ok: true, dev_token: token, message: 'Dev mode: use dev_token to reset (in production this is emailed).' });
  }
  res.json({ ok: true, message: 'If an account exists for that email, a reset link has been sent.' });
});
app.post('/api/auth/reset', (req, res) => {
  const { token, password } = req.body || {};
  if (!token || !password || password.length < 8) return res.status(400).json({ error: 'Token and password (min 8 chars) required' });
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const u = db.prepare('SELECT * FROM users WHERE reset_token_hash=?').get(hash);
  if (!u || new Date(u.reset_expires) < new Date()) return res.status(400).json({ error: 'Reset token invalid or expired' });
  db.prepare('UPDATE users SET password_hash=?, reset_token_hash=NULL, reset_expires=NULL, failed_attempts=0, locked_until=NULL WHERE id=?').run(bcrypt.hashSync(password, 10), u.id);
  audit(u.id, u.client_id, 'PASSWORD_RESET', 'Password reset completed', req.ip);
  res.json({ ok: true });
});
app.post('/api/auth/change-password', requireAuth, (req, res) => {
  const { current, next } = req.body || {};
  if (!current || !next || next.length < 8) return res.status(400).json({ error: 'Current and new password (min 8 chars) required' });
  if (!bcrypt.compareSync(current, req.user.password_hash)) return res.status(401).json({ error: 'Current password incorrect' });
  db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(bcrypt.hashSync(next, 10), req.user.id);
  audit(req.user.id, req.user.client_id, 'PASSWORD_CHANGED', 'Password changed', req.ip);
  res.json({ ok: true });
});

// ---------- DASHBOARD / ANALYTICS ----------
app.get('/api/dashboard/stats', requireAuth, (req, res) => {
  const cid = scopeClientId(req);
  const w = cid ? 'WHERE client_id=?' : '';
  const args = cid ? [cid] : [];
  const clients = cid ? 1 : db.prepare('SELECT COUNT(*) c FROM clients').get().c;
  const websites = db.prepare(`SELECT COUNT(*) c FROM websites ${w}`).get(...args).c;
  const revenue = cid
    ? db.prepare("SELECT COALESCE(SUM(total),0) s FROM orders WHERE client_id=? AND status != 'Cancelled'").get(cid).s
    : db.prepare("SELECT COALESCE(SUM(total),0) s FROM orders WHERE status != 'Cancelled'").get().s;
  const visitors = db.prepare(`SELECT COALESCE(SUM(visitors),0) s FROM websites ${w}`).get(...args).s;
  const orders = db.prepare(`SELECT COUNT(*) c FROM orders ${w}`).get(...args).c;
  const products = db.prepare(`SELECT COUNT(*) c FROM products ${w}`).get(...args).c;
  const customers = db.prepare(`SELECT COUNT(*) c FROM customers ${w}`).get(...args).c;
  const payments = db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM payments ${w}`).get(...args).s;
  // 25-day series for chart
  const series = [];
  for (let i=24;i>=0;i--) {
    const d = new Date(Date.now()-i*24*60*60*1000);
    const label = d.toLocaleDateString('en-GB',{day:'numeric',month:'short'});
    const base = 40000 + Math.round(Math.sin(i/3.2)*18000) + (24-i)*3800;
    series.push({ date: label, revenue: Math.max(12000, base + (i%5)*3200), visitors: Math.max(8000, Math.round(base*0.62)) });
  }
  const dist = cid
    ? [{name:'Active',value:1},{name:'Pending',value:0},{name:'Suspended',value:0}]
    : [
      {name:'Active', value: db.prepare("SELECT COUNT(*) c FROM clients WHERE status='Active'").get().c},
      {name:'Pending', value: db.prepare("SELECT COUNT(*) c FROM clients WHERE status='Pending'").get().c},
      {name:'Suspended', value: db.prepare("SELECT COUNT(*) c FROM clients WHERE status='Suspended'").get().c},
    ];
  const topWebsites = db.prepare(`SELECT w.*, c.name as client_name FROM websites w LEFT JOIN clients c ON c.id=w.client_id ${cid?'WHERE w.client_id=?':''} ORDER BY visitors DESC LIMIT 5`).all(...args);
  const recent = db.prepare(`SELECT * FROM audit_logs ${cid?'WHERE client_id=?':''} ORDER BY id DESC LIMIT 8`).all(...args);
  const recentClients = db.prepare(`SELECT * FROM clients ${cid?'WHERE id=?':''} ORDER BY id DESC LIMIT 5`).all(...args);
  const orderStats = db.prepare(`SELECT status, COUNT(*) c FROM orders ${w} GROUP BY status`).all(...args);
  res.json({ clients, websites, revenue, visitors, orders, products, customers, payments, series, dist, topWebsites, recent, recentClients, orderStats });
});

// ---------- CLIENTS (Master only for create/delete; client owner sees own) ----------
app.get('/api/clients', requireAuth, (req, res) => {
  if (isClient(req.user)) {
    const c = db.prepare('SELECT * FROM clients WHERE id=?').get(req.user.client_id);
    return res.json([c].filter(Boolean));
  }
  const q = (req.query.q||'').toLowerCase();
  let rows = db.prepare('SELECT * FROM clients ORDER BY id DESC').all();
  if (q) rows = rows.filter(r => r.name.toLowerCase().includes(q) || r.domain.toLowerCase().includes(q) || r.status.toLowerCase().includes(q));
  if (req.query.status) rows = rows.filter(r => r.status === req.query.status);
  res.json(rows);
});
app.post('/api/clients', requireAuth, requireRole('SUPER_ADMIN'), (req, res) => {
  const { name, domain, business_type, plan, contact_email, phone, modules, owner_email, owner_password, owner_name } = req.body || {};
  if (!name || !domain || !validEmail(contact_email)) return res.status(400).json({ error: 'Name, domain and valid contact email required' });
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'') + '-' + Date.now().toString(36);
  try {
    const r = db.prepare('INSERT INTO clients (name,slug,domain,business_type,plan,status,modules,contact_email,phone) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(esc(name), slug, esc(domain), esc(business_type||'Retail'), esc(plan||'Starter'), 'Active', JSON.stringify(modules||['orders','products','customers','payments','reports','settings']), contact_email, esc(phone||''));
    const cid = Number(r.lastInsertRowid);
    // Auto-create website + owner account
    db.prepare('INSERT INTO websites (client_id,name,domain,status,visitors,revenue,growth) VALUES (?,?,?,?,0,0,0)').run(cid, name, domain, 'Online');
    if (owner_email && validEmail(owner_email) && owner_password && owner_password.length >= 8) {
      db.prepare('INSERT INTO users (email,password_hash,name,role,client_id,permissions) VALUES (?,?,?,?,?,?)')
        .run(owner_email.toLowerCase(), bcrypt.hashSync(owner_password,10), esc(owner_name||name+' Owner'), 'CLIENT_OWNER', cid, '["*"]');
    }
    audit(req.user.id, cid, 'CLIENT_CREATED', `${name} created`, req.ip);
    notify(req.user.id, 'New client registered', `${name} joined VELCOR Admin System`);
    res.status(201).json(db.prepare('SELECT * FROM clients WHERE id=?').get(cid));
  } catch(e) { res.status(400).json({ error: e.message }); }
});
app.get('/api/clients/:id', requireAuth, (req, res) => {
  const c = db.prepare('SELECT * FROM clients WHERE id=?').get(req.params.id);
  if (!c) return res.status(404).json({ error: 'Client not found' });
  if (!assertClientAccess(req, c.id)) return res.status(403).json({ error: 'Access denied' });
  res.json(c);
});
app.put('/api/clients/:id', requireAuth, (req, res) => {
  const c = db.prepare('SELECT * FROM clients WHERE id=?').get(req.params.id);
  if (!c) return res.status(404).json({ error: 'Client not found' });
  if (!assertClientAccess(req, c.id)) return res.status(403).json({ error: 'Access denied' });
  if (isClient(req.user) && req.user.role !== 'CLIENT_OWNER') return res.status(403).json({ error: 'Insufficient permissions' });
  const { name, domain, business_type, plan, contact_email, phone, modules, status } = req.body || {};
  const allowedStatus = isMaster(req.user) ? (status||c.status) : c.status;
  db.prepare('UPDATE clients SET name=?,domain=?,business_type=?,plan=?,contact_email=?,phone=?,modules=?,status=? WHERE id=?')
    .run(esc(name||c.name), esc(domain||c.domain), esc(business_type||c.business_type), esc(plan||c.plan), contact_email||c.contact_email, esc(phone||c.phone), JSON.stringify(modules||parseJSON(c.modules,[])), allowedStatus, c.id);
  audit(req.user.id, c.id, 'CLIENT_UPDATED', `${c.name} updated`, req.ip);
  res.json(db.prepare('SELECT * FROM clients WHERE id=?').get(c.id));
});
app.post('/api/clients/:id/suspend', requireAuth, requireRole('SUPER_ADMIN','VELCOR_STAFF'), (req, res) => {
  db.prepare("UPDATE clients SET status='Suspended' WHERE id=?").run(req.params.id);
  audit(req.user.id, Number(req.params.id), 'CLIENT_SUSPENDED', 'Client suspended', req.ip);
  res.json({ ok: true });
});
app.post('/api/clients/:id/reactivate', requireAuth, requireRole('SUPER_ADMIN','VELCOR_STAFF'), (req, res) => {
  db.prepare("UPDATE clients SET status='Active' WHERE id=?").run(req.params.id);
  audit(req.user.id, Number(req.params.id), 'CLIENT_REACTIVATED', 'Client reactivated', req.ip);
  res.json({ ok: true });
});
app.delete('/api/clients/:id', requireAuth, requireRole('SUPER_ADMIN'), (req, res) => {
  db.prepare('DELETE FROM clients WHERE id=?').run(req.params.id);
  audit(req.user.id, Number(req.params.id), 'CLIENT_DELETED', 'Client deleted', req.ip);
  res.json({ ok: true });
});

// ---------- WEBSITES ----------
app.get('/api/websites', requireAuth, (req, res) => {
  const cid = scopeClientId(req);
  const rows = cid
    ? db.prepare('SELECT w.*, c.name as client_name FROM websites w LEFT JOIN clients c ON c.id=w.client_id WHERE w.client_id=? ORDER BY w.id DESC').all(cid)
    : db.prepare('SELECT w.*, c.name as client_name FROM websites w LEFT JOIN clients c ON c.id=w.client_id ORDER BY w.id DESC').all();
  res.json(rows);
});
app.post('/api/websites', requireAuth, (req, res) => {
  let { client_id, name, domain, status } = req.body || {};
  if (!name || !domain) return res.status(400).json({ error: 'Name and domain required' });
  if (isClient(req.user)) client_id = req.user.client_id;
  if (!client_id) return res.status(400).json({ error: 'client_id required' });
  if (!assertClientAccess(req, client_id)) return res.status(403).json({ error: 'Access denied' });
  const r = db.prepare('INSERT INTO websites (client_id,name,domain,status,visitors,revenue,growth) VALUES (?,?,?,?,0,0,0)')
    .run(Number(client_id), esc(name), esc(domain), esc(status||'Online'));
  audit(req.user.id, Number(client_id), 'WEBSITE_CREATED', `${name} created`, req.ip);
  res.status(201).json(db.prepare('SELECT * FROM websites WHERE id=?').get(Number(r.lastInsertRowid)));
});
app.put('/api/websites/:id', requireAuth, (req, res) => {
  const w = db.prepare('SELECT * FROM websites WHERE id=?').get(req.params.id);
  if (!w) return res.status(404).json({ error: 'Website not found' });
  if (!assertClientAccess(req, w.client_id)) return res.status(403).json({ error: 'Access denied' });
  const { name, domain, status, visitors, revenue } = req.body || {};
  db.prepare('UPDATE websites SET name=?,domain=?,status=?,visitors=?,revenue=? WHERE id=?')
    .run(esc(name||w.name), esc(domain||w.domain), esc(status||w.status), Number(visitors??w.visitors), Number(revenue??w.revenue), w.id);
  audit(req.user.id, w.client_id, 'WEBSITE_UPDATED', `${w.name} updated`, req.ip);
  res.json(db.prepare('SELECT * FROM websites WHERE id=?').get(w.id));
});
app.delete('/api/websites/:id', requireAuth, (req, res) => {
  const w = db.prepare('SELECT * FROM websites WHERE id=?').get(req.params.id);
  if (!w) return res.status(404).json({ error: 'Website not found' });
  if (!assertClientAccess(req, w.client_id)) return res.status(403).json({ error: 'Access denied' });
  db.prepare('DELETE FROM websites WHERE id=?').run(w.id);
  audit(req.user.id, w.client_id, 'WEBSITE_DELETED', `${w.name} deleted`, req.ip);
  res.json({ ok: true });
});

// ---------- ORDERS ----------
app.get('/api/orders', requireAuth, (req, res) => {
  const cid = scopeClientId(req);
  let rows = cid
    ? db.prepare('SELECT o.*, c.name as client_name FROM orders o LEFT JOIN clients c ON c.id=o.client_id WHERE o.client_id=? ORDER BY o.id DESC').all(cid)
    : db.prepare('SELECT o.*, c.name as client_name FROM orders o LEFT JOIN clients c ON c.id=o.client_id ORDER BY o.id DESC').all();
  if (req.query.status) rows = rows.filter(r => r.status === req.query.status);
  if (req.query.q) { const q=req.query.q.toLowerCase(); rows = rows.filter(r => r.ref.toLowerCase().includes(q)||r.customer_name.toLowerCase().includes(q)); }
  res.json(rows);
});
app.post('/api/orders', requireAuth, (req, res) => {
  let { client_id, customer_name, customer_email, total, status, items } = req.body || {};
  if (!customer_name || total === undefined) return res.status(400).json({ error: 'Customer name and total required' });
  if (isClient(req.user)) client_id = req.user.client_id;
  if (!client_id) return res.status(400).json({ error: 'client_id required' });
  if (!assertClientAccess(req, client_id)) return res.status(403).json({ error: 'Access denied' });
  const ref = 'EVT-' + Math.floor(1000 + Math.random()*9000);
  const r = db.prepare('INSERT INTO orders (client_id,ref,customer_name,customer_email,items,total,status) VALUES (?,?,?,?,?,?,?)')
    .run(Number(client_id), ref, esc(customer_name), esc(customer_email||''), JSON.stringify(items||[]), Number(total), esc(status||'Pending'));
  audit(req.user.id, Number(client_id), 'ORDER_CREATED', `Order ${ref} created`, req.ip);
  res.status(201).json(db.prepare('SELECT * FROM orders WHERE id=?').get(Number(r.lastInsertRowid)));
});
app.put('/api/orders/:id/status', requireAuth, (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id=?').get(req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  if (!assertClientAccess(req, o.client_id)) return res.status(403).json({ error: 'Access denied' });
  const { status } = req.body || {};
  if (!['Pending','Processing','Completed','Cancelled'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
  db.prepare('UPDATE orders SET status=? WHERE id=?').run(status, o.id);
  audit(req.user.id, o.client_id, 'ORDER_STATUS', `Order ${o.ref} → ${status}`, req.ip);
  res.json(db.prepare('SELECT * FROM orders WHERE id=?').get(o.id));
});
app.delete('/api/orders/:id', requireAuth, (req, res) => {
  const o = db.prepare('SELECT * FROM orders WHERE id=?').get(req.params.id);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  if (!assertClientAccess(req, o.client_id)) return res.status(403).json({ error: 'Access denied' });
  db.prepare('DELETE FROM orders WHERE id=?').run(o.id);
  audit(req.user.id, o.client_id, 'ORDER_DELETED', `Order ${o.ref} deleted`, req.ip);
  res.json({ ok: true });
});

// ---------- PRODUCTS ----------
app.get('/api/products', requireAuth, (req, res) => {
  const cid = scopeClientId(req);
  const rows = cid
    ? db.prepare('SELECT p.*, c.name as client_name FROM products p LEFT JOIN clients c ON c.id=p.client_id WHERE p.client_id=? ORDER BY p.id DESC').all(cid)
    : db.prepare('SELECT p.*, c.name as client_name FROM products p LEFT JOIN clients c ON c.id=p.client_id ORDER BY p.id DESC').all();
  res.json(rows);
});
app.post('/api/products', requireAuth, (req, res) => {
  let { client_id, name, sku, price, stock, category, status } = req.body || {};
  if (!name || !sku || price === undefined) return res.status(400).json({ error: 'Name, SKU and price required' });
  if (isClient(req.user)) client_id = req.user.client_id;
  if (!client_id) return res.status(400).json({ error: 'client_id required' });
  if (!assertClientAccess(req, client_id)) return res.status(403).json({ error: 'Access denied' });
  const r = db.prepare('INSERT INTO products (client_id,name,sku,price,stock,category,status) VALUES (?,?,?,?,?,?,?)')
    .run(Number(client_id), esc(name), esc(sku), Number(price), Number(stock||0), esc(category||'General'), esc(status||'Active'));
  audit(req.user.id, Number(client_id), 'PRODUCT_CREATED', `${name} created`, req.ip);
  res.status(201).json(db.prepare('SELECT * FROM products WHERE id=?').get(Number(r.lastInsertRowid)));
});
app.put('/api/products/:id', requireAuth, (req, res) => {
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(req.params.id);
  if (!p) return res.status(404).json({ error: 'Product not found' });
  if (!assertClientAccess(req, p.client_id)) return res.status(403).json({ error: 'Access denied' });
  const { name, sku, price, stock, category, status } = req.body || {};
  db.prepare('UPDATE products SET name=?,sku=?,price=?,stock=?,category=?,status=? WHERE id=?')
    .run(esc(name||p.name), esc(sku||p.sku), Number(price??p.price), Number(stock??p.stock), esc(category||p.category), esc(status||p.status), p.id);
  audit(req.user.id, p.client_id, 'PRODUCT_UPDATED', `${p.name} updated`, req.ip);
  res.json(db.prepare('SELECT * FROM products WHERE id=?').get(p.id));
});
app.delete('/api/products/:id', requireAuth, (req, res) => {
  const p = db.prepare('SELECT * FROM products WHERE id=?').get(req.params.id);
  if (!p) return res.status(404).json({ error: 'Product not found' });
  if (!assertClientAccess(req, p.client_id)) return res.status(403).json({ error: 'Access denied' });
  db.prepare('DELETE FROM products WHERE id=?').run(p.id);
  audit(req.user.id, p.client_id, 'PRODUCT_DELETED', `${p.name} deleted`, req.ip);
  res.json({ ok: true });
});

// ---------- CUSTOMERS ----------
app.get('/api/customers', requireAuth, (req, res) => {
  const cid = scopeClientId(req);
  const rows = cid
    ? db.prepare('SELECT cu.*, c.name as client_name FROM customers cu LEFT JOIN clients c ON c.id=cu.client_id WHERE cu.client_id=? ORDER BY cu.id DESC').all(cid)
    : db.prepare('SELECT cu.*, c.name as client_name FROM customers cu LEFT JOIN clients c ON c.id=cu.client_id ORDER BY cu.id DESC').all();
  res.json(rows);
});
app.post('/api/customers', requireAuth, (req, res) => {
  let { client_id, name, email, phone } = req.body || {};
  if (!name || !validEmail(email)) return res.status(400).json({ error: 'Name and valid email required' });
  if (isClient(req.user)) client_id = req.user.client_id;
  if (!client_id) return res.status(400).json({ error: 'client_id required' });
  if (!assertClientAccess(req, client_id)) return res.status(403).json({ error: 'Access denied' });
  const r = db.prepare('INSERT INTO customers (client_id,name,email,phone,total_spent,orders_count) VALUES (?,?,?,?,0,0)')
    .run(Number(client_id), esc(name), email.toLowerCase(), esc(phone||''));
  audit(req.user.id, Number(client_id), 'CUSTOMER_CREATED', `${name} added`, req.ip);
  res.status(201).json(db.prepare('SELECT * FROM customers WHERE id=?').get(Number(r.lastInsertRowid)));
});
app.put('/api/customers/:id', requireAuth, (req, res) => {
  const cu = db.prepare('SELECT * FROM customers WHERE id=?').get(req.params.id);
  if (!cu) return res.status(404).json({ error: 'Customer not found' });
  if (!assertClientAccess(req, cu.client_id)) return res.status(403).json({ error: 'Access denied' });
  const { name, email, phone } = req.body || {};
  db.prepare('UPDATE customers SET name=?,email=?,phone=? WHERE id=?').run(esc(name||cu.name), email||cu.email, esc(phone||cu.phone), cu.id);
  audit(req.user.id, cu.client_id, 'CUSTOMER_UPDATED', `${cu.name} updated`, req.ip);
  res.json(db.prepare('SELECT * FROM customers WHERE id=?').get(cu.id));
});
app.delete('/api/customers/:id', requireAuth, (req, res) => {
  const cu = db.prepare('SELECT * FROM customers WHERE id=?').get(req.params.id);
  if (!cu) return res.status(404).json({ error: 'Customer not found' });
  if (!assertClientAccess(req, cu.client_id)) return res.status(403).json({ error: 'Access denied' });
  db.prepare('DELETE FROM customers WHERE id=?').run(cu.id);
  audit(req.user.id, cu.client_id, 'CUSTOMER_DELETED', `${cu.name} deleted`, req.ip);
  res.json({ ok: true });
});

// ---------- PAYMENTS ----------
app.get('/api/payments', requireAuth, (req, res) => {
  const cid = scopeClientId(req);
  const rows = cid
    ? db.prepare('SELECT p.*, c.name as client_name FROM payments p LEFT JOIN clients c ON c.id=p.client_id WHERE p.client_id=? ORDER BY p.id DESC').all(cid)
    : db.prepare('SELECT p.*, c.name as client_name FROM payments p LEFT JOIN clients c ON c.id=p.client_id ORDER BY p.id DESC').all();
  res.json(rows);
});
app.post('/api/payments', requireAuth, (req, res) => {
  let { client_id, amount, method, status } = req.body || {};
  if (amount === undefined) return res.status(400).json({ error: 'Amount required' });
  if (isClient(req.user)) client_id = req.user.client_id;
  if (!client_id) return res.status(400).json({ error: 'client_id required' });
  if (!assertClientAccess(req, client_id)) return res.status(403).json({ error: 'Access denied' });
  const r = db.prepare('INSERT INTO payments (client_id,amount,method,status) VALUES (?,?,?,?)')
    .run(Number(client_id), Number(amount), esc(method||'M-Pesa'), esc(status||'Paid'));
  audit(req.user.id, Number(client_id), 'PAYMENT_RECORDED', `KSh ${Number(amount).toLocaleString()} recorded`, req.ip);
  res.status(201).json(db.prepare('SELECT * FROM payments WHERE id=?').get(Number(r.lastInsertRowid)));
});

// ---------- STAFF / USERS ----------
app.get('/api/staff', requireAuth, requireRole('SUPER_ADMIN','VELCOR_STAFF','CLIENT_OWNER'), (req, res) => {
  let rows;
  if (isClient(req.user)) rows = db.prepare('SELECT * FROM users WHERE client_id=? ORDER BY id DESC').all(req.user.client_id);
  else rows = db.prepare('SELECT * FROM users ORDER BY id DESC').all();
  res.json(rows.map(safeUser));
});
app.post('/api/staff', requireAuth, requireRole('SUPER_ADMIN','CLIENT_OWNER'), (req, res) => {
  let { email, password, name, role, client_id, permissions } = req.body || {};
  if (!validEmail(email) || !password || password.length < 8 || !name) return res.status(400).json({ error: 'Name, valid email and password (min 8) required' });
  if (isClient(req.user)) { role = 'CLIENT_STAFF'; client_id = req.user.client_id; }
  if (!role) return res.status(400).json({ error: 'Role required' });
  if (role.startsWith('CLIENT') && !client_id) return res.status(400).json({ error: 'client_id required for client roles' });
  try {
    const r = db.prepare('INSERT INTO users (email,password_hash,name,role,client_id,permissions) VALUES (?,?,?,?,?,?)')
      .run(email.toLowerCase(), bcrypt.hashSync(password,10), esc(name), role, client_id?Number(client_id):null, JSON.stringify(permissions||[]));
    audit(req.user.id, client_id?Number(client_id):null, 'STAFF_CREATED', `${name} (${role}) created`, req.ip);
    res.status(201).json(safeUser(db.prepare('SELECT * FROM users WHERE id=?').get(Number(r.lastInsertRowid))));
  } catch(e) { res.status(400).json({ error: e.message }); }
});
app.put('/api/staff/:id', requireAuth, requireRole('SUPER_ADMIN','CLIENT_OWNER'), (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'User not found' });
  if (isClient(req.user) && u.client_id !== req.user.client_id) return res.status(403).json({ error: 'Access denied' });
  if (u.id === req.user.id) return res.status(400).json({ error: 'Cannot edit your own account here' });
  const { name, role, permissions, is_active } = req.body || {};
  db.prepare('UPDATE users SET name=?,role=?,permissions=?,is_active=? WHERE id=?')
    .run(esc(name||u.name), role||u.role, JSON.stringify(permissions??parseJSON(u.permissions,[])), is_active===undefined?u.is_active:(is_active?1:0), u.id);
  audit(req.user.id, u.client_id, 'STAFF_UPDATED', `${u.name} updated`, req.ip);
  res.json(safeUser(db.prepare('SELECT * FROM users WHERE id=?').get(u.id)));
});
app.delete('/api/staff/:id', requireAuth, requireRole('SUPER_ADMIN','CLIENT_OWNER'), (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'User not found' });
  if (isClient(req.user) && u.client_id !== req.user.client_id) return res.status(403).json({ error: 'Access denied' });
  if (u.id === req.user.id) return res.status(400).json({ error: 'Cannot delete yourself' });
  db.prepare('DELETE FROM users WHERE id=?').run(u.id);
  audit(req.user.id, u.client_id, 'STAFF_DELETED', `${u.name} deleted`, req.ip);
  res.json({ ok: true });
});

// ---------- LOGS / NOTIFICATIONS / SETTINGS / SEARCH ----------
app.get('/api/logs', requireAuth, (req, res) => {
  const cid = scopeClientId(req);
  const rows = cid
    ? db.prepare('SELECT a.*, u.name as user_name FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id WHERE a.client_id=? ORDER BY a.id DESC LIMIT 200').all(cid)
    : db.prepare('SELECT a.*, u.name as user_name FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 200').all();
  res.json(rows);
});
app.get('/api/notifications', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 30').all(req.user.id);
  res.json(rows);
});
app.post('/api/notifications/:id/read', requireAuth, (req, res) => {
  db.prepare('UPDATE notifications SET is_read=1 WHERE id=? AND user_id=?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});
app.post('/api/notifications/read-all', requireAuth, (req, res) => {
  db.prepare('UPDATE notifications SET is_read=1 WHERE user_id=?').run(req.user.id);
  res.json({ ok: true });
});
app.get('/api/settings', requireAuth, (req, res) => {
  const keys = ['system_name','support_email','maintenance_mode','session_hours'];
  const out = {}; keys.forEach(k => out[k] = getSetting(k,''));
  res.json(out);
});
app.put('/api/settings', requireAuth, requireRole('SUPER_ADMIN'), (req, res) => {
  const { system_name, support_email, maintenance_mode, session_hours } = req.body || {};
  if (system_name!==undefined) setSetting('system_name', system_name);
  if (support_email!==undefined) setSetting('support_email', support_email);
  if (maintenance_mode!==undefined) setSetting('maintenance_mode', maintenance_mode);
  if (session_hours!==undefined) setSetting('session_hours', session_hours);
  audit(req.user.id, null, 'SETTINGS_UPDATED', 'System settings updated', req.ip);
  res.json({ ok: true });
});
app.get('/api/search', requireAuth, (req, res) => {
  const q = (req.query.q||'').toLowerCase();
  if (!q) return res.json({ clients: [], websites: [], orders: [] });
  const cid = scopeClientId(req);
  const clients = db.prepare('SELECT * FROM clients').all().filter(c => (!cid || c.id===cid) && (c.name.toLowerCase().includes(q)||c.domain.toLowerCase().includes(q))).slice(0,5);
  const websites = db.prepare('SELECT * FROM websites').all().filter(w => (!cid || w.client_id===cid) && (w.name.toLowerCase().includes(q)||w.domain.toLowerCase().includes(q))).slice(0,5);
  const orders = db.prepare('SELECT * FROM orders').all().filter(o => (!cid || o.client_id===cid) && (o.ref.toLowerCase().includes(q)||o.customer_name.toLowerCase().includes(q))).slice(0,5);
  res.json({ clients, websites, orders });
});
app.get('/api/health', (req, res) => res.json({ ok: true, service: 'VELCOR Admin API', time: new Date().toISOString() }));

app.listen(PORT, '0.0.0.0', () => console.log(`VELCOR API listening on :${PORT}`));
