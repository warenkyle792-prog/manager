// VELCOR Admin API — Express + PostgreSQL (PGlite)
// Security: JWT httpOnly cookie, bcrypt, RBAC + per-user permissions, tenant
// isolation, audit logs, rate limiting, lockout, CSRF double-submit,
// parameterized queries, error logging, API metrics.
import express from 'express';
import 'express-async-errors'; // route async errors to the error middleware
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, q, one, run, j, fmt, fmtAll, migrate, migrationStatus, audit, notify, getSetting, setSetting, cleanupMetrics, backupDataDir, DB_PATH } from './db.js';
import { seed } from './seed.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3001;
const isProd = process.env.NODE_ENV === 'production';
const JWT_SECRET = process.env.JWT_SECRET || 'velcor-dev-secret-change-in-production-32chars!!';
// Secret management: never run production on the development secret.
if (isProd && (!process.env.JWT_SECRET || JWT_SECRET.length < 32 || JWT_SECRET.startsWith('velcor-dev-secret'))) {
  console.error('FATAL: set a strong JWT_SECRET (32+ chars, not the dev default) before running with NODE_ENV=production.');
  process.exit(1);
}
const STARTED = Date.now();
// Error messages: never leak internals in production.
const emsg = (e) => (isProd ? 'Internal server error' : (e && e.message) || 'Unexpected error');
const rmsg = (e) => (isProd ? 'Request could not be processed' : (e && e.message) || 'Request failed');
const logErr = (e) => console.error(`[${new Date().toISOString()}]`, e);

app.use(helmet({ contentSecurityPolicy: false }));
// CORS: permissive in development; in production only explicit origins
// (same-origin deployments need no CORS at all — SERVE_CLIENT handles that).
const corsOrigins = process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',').map(s => s.trim()).filter(Boolean) : null;
app.use(cors({ origin: corsOrigins ? corsOrigins : !isProd, credentials: true }));
if (isProd) app.set('trust proxy', 1); // real client IP for rate limiting + audit behind nginx
app.use(express.json({ limit: '6mb' })); // allows base64 image uploads
app.use(cookieParser());

// ---------- static uploads (locked-down headers: never executable) ----------
const UPLOAD_DIR = path.join(__dirname, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
app.use('/uploads', (req, res, next) => {
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
}, express.static(UPLOAD_DIR, { maxAge: '7d', immutable: true }));

// ---------- CSRF: double-submit cookie ----------
app.use((req, res, next) => {
  if (!req.cookies.velcor_csrf) {
    const t = crypto.randomBytes(24).toString('hex');
    res.cookie('velcor_csrf', t, { httpOnly: false, sameSite: 'lax', secure: isProd });
  }
  next();
});
function csrf(req, res, next) {
  if (['GET','HEAD','OPTIONS'].includes(req.method)) return next();
  if (['/api/auth/login','/api/auth/forgot','/api/auth/reset'].includes(req.path)) return next();
  const cookie = req.cookies.velcor_csrf;
  const header = req.headers['x-csrf-token'];
  if (!cookie || !header || cookie !== header) return res.status(403).json({ error: 'CSRF validation failed' });
  next();
}
app.use(csrf);

// ---------- helpers ----------
const MASTER_ROLES = ['SUPER_ADMIN','VELCOR_STAFF'];
const CLIENT_ROLES = ['CLIENT_OWNER','CLIENT_STAFF'];
const isMaster = (u) => MASTER_ROLES.includes(u.role);
const isClient = (u) => CLIENT_ROLES.includes(u.role);
const parseJSON = (s, d) => { try { return JSON.parse(s ?? ''); } catch { return d; } };
const arr = (v, d = []) => (Array.isArray(v) ? v : j(v, d));

export const ORDER_STATUSES = ['Pending','Confirmed','Processing','Ready for Pickup','Out for Delivery','Completed','Cancelled'];
export const PERMISSION_CATALOG = [
  'orders:view','orders:create','orders:update','orders:delete',
  'products:view','products:create','products:update','products:delete',
  'customers:view','customers:update',
  'payments:view','payments:update',
  'bookings:view','bookings:update',
  'reports:view','logs:view','settings:update','staff:manage'
];
export const ROLE_CATALOG = [
  { role: 'SUPER_ADMIN', label: 'VELCOR Super Admin', scope: 'Full platform control', client: false },
  { role: 'VELCOR_STAFF', label: 'VELCOR Staff', scope: 'Restricted permissions assigned by super admin', client: false },
  { role: 'CLIENT_OWNER', label: 'Client Owner', scope: 'Full control of own business', client: true },
  { role: 'CLIENT_STAFF', label: 'Client Staff', scope: 'Limited access per assigned permissions', client: true },
];

const safeUser = (u) => ({
  id: u.id, email: u.email, name: u.name, role: u.role, client_id: u.client_id,
  permissions: arr(u.permissions, []), is_active: !!u.is_active,
  last_login: u.last_login ? fmt({ d: u.last_login }).d : null
});

function signToken(u, hours) {
  return jwt.sign({ id: u.id, email: u.email, role: u.role, client_id: u.client_id, v: u.session_version || 0 }, JWT_SECRET, { expiresIn: `${hours}h` });
}
async function sessionHours() {
  const h = Number(await getSetting('session_hours', '8'));
  return h > 0 && h <= 72 ? h : 8;
}
// Maintenance mode (system setting), cached 10s to avoid a query per request.
let maintCache = { value: 'off', at: 0 };
async function maintenanceOn() {
  if (Date.now() - maintCache.at > 10000) {
    maintCache = { value: await getSetting('maintenance_mode', 'off'), at: Date.now() };
  }
  return maintCache.value === 'on';
}
async function requireAuth(req, res, next) {
  try {
    const tok = req.cookies.velcor_token || (req.headers.authorization || '').replace('Bearer ', '');
    if (!tok) return res.status(401).json({ error: 'Not authenticated' });
    const payload = jwt.verify(tok, JWT_SECRET);
    const u = await one('SELECT * FROM users WHERE id = $1', [payload.id]);
    if (!u || !u.is_active) return res.status(401).json({ error: 'Account disabled' });
    // session revocation: password reset/change or admin action bumps session_version
    if ((u.session_version || 0) !== (payload.v || 0)) return res.status(401).json({ error: 'Session revoked. Please sign in again.' });
    if (u.locked_until && new Date(u.locked_until) > new Date()) return res.status(423).json({ error: 'Account locked. Try again later.' });
    if (isClient(u)) {
      const c = await one('SELECT * FROM clients WHERE id = $1', [u.client_id]);
      if (!c) return res.status(403).json({ error: 'Client not found' });
      if (c.status === 'Suspended') return res.status(403).json({ error: 'Your client account is suspended. Contact VELCOR support.' });
      req.client = c;
    }
    // Maintenance mode: masters keep working, everyone else is stopped at the API.
    if (!MASTER_ROLES.includes(u.role) && !req.path.startsWith('/api/auth/') && await maintenanceOn()) {
      return res.status(503).json({ error: 'Maintenance in progress. Please try again shortly.' });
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
    const perms = arr(req.user.permissions, []);
    if (perms.includes('*') || perms.includes(perm)) return next();
    return res.status(403).json({ error: 'Permission denied: ' + perm });
  };
}
// Tenant scope: client users ALWAYS scoped to their own client_id (never from input).
function scopeClientId(req) {
  if (isClient(req.user)) return req.user.client_id;
  const val = req.query.client_id || req.body?.client_id;
  return val ? Number(val) : null;
}
function assertClientAccess(req, clientId) {
  if (isClient(req.user) && Number(clientId) !== Number(req.user.client_id)) return false;
  return true;
}
const esc = (s, max = 500) => String(s ?? '').trim().slice(0, max);
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e || '');
const int = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? Math.trunc(n) : d; };
function pageParams(req, defLimit = 20) {
  const page = Math.max(1, int(req.query.page, 1));
  const limit = Math.min(100, Math.max(1, int(req.query.limit, defLimit)));
  return { page, limit, offset: (page - 1) * limit };
}

// ---------- monitoring: metrics + error logs ----------
app.use('/api', (req, res, next) => {
  if (req.path === '/system/metrics' || req.path === '/health') return next();
  const t0 = Date.now();
  res.on('finish', () => {
    try {
      q('INSERT INTO api_metrics (method, path, status, duration_ms, user_id) VALUES ($1,$2,$3,$4,$5)',
        [req.method, req.path, res.statusCode, Date.now() - t0, req.user?.id || null]).catch(() => {});
    } catch {}
  });
  next();
});

// ---------- AUTH ----------
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, message: { error: 'Too many login attempts. Try again in 15 minutes.' } });
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, message: { error: 'Too many attempts. Try again in 15 minutes.' } });
app.post('/api/auth/login', loginLimiter, async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!validEmail(email) || !password) return res.status(400).json({ error: 'Email and password are required' });
    const u = await one('SELECT * FROM users WHERE email = $1', [email.toLowerCase()]);
    if (!u) return res.status(401).json({ error: 'Invalid email or password' });
    if (!u.is_active) return res.status(403).json({ error: 'Account is disabled. Contact administrator.' });
    if (u.locked_until && new Date(u.locked_until) > new Date()) return res.status(423).json({ error: 'Account locked due to failed attempts. Try again later.' });
    if (!(await bcrypt.compare(password, u.password_hash))) {
      const fails = (u.failed_attempts || 0) + 1;
      const locked = fails >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : u.locked_until;
      await q('UPDATE users SET failed_attempts = $1, locked_until = $2 WHERE id = $3', [fails, locked, u.id]);
      await audit(u.id, u.client_id, 'LOGIN_FAILED', `Failed login attempt (${fails})`, req.ip);
      return res.status(401).json({ error: fails >= 5 ? 'Account locked for 15 minutes after 5 failed attempts.' : 'Invalid email or password' });
    }
    if (u.client_id) {
      const client = await one('SELECT status FROM clients WHERE id = $1', [u.client_id]);
      if (client && client.status !== 'Active') {
        await audit(u.id, u.client_id, 'LOGIN_FAILED', `Login blocked — client is ${client.status}`, req.ip);
        return res.status(403).json({ error: `Client account is currently ${client.status}. Contact support.` });
      }
    }
    await q('UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login = now() WHERE id = $1', [u.id]);
    const hours = await sessionHours();
    const token = signToken(u, hours);
    res.cookie('velcor_token', token, { httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: hours * 60 * 60 * 1000 });
    await audit(u.id, u.client_id, 'LOGIN', `${u.name} signed in`, req.ip);
    res.json({ user: safeUser(u) });
  } catch (e) { logErr(e); res.status(500).json({ error: emsg(e) }); }
});
app.post('/api/auth/logout', requireAuth, async (req, res) => {
  await audit(req.user.id, req.user.client_id, 'LOGOUT', `${req.user.name} signed out`, req.ip);
  res.clearCookie('velcor_token');
  res.json({ ok: true });
});
app.get('/api/auth/me', requireAuth, async (req, res) => {
  const out = { user: safeUser(req.user) };
  if (isClient(req.user) && req.client) {
    out.client = { id: req.client.id, name: req.client.name, business_type: req.client.business_type, plan: req.client.plan, modules: arr(req.client.modules, []) };
  }
  res.json(out);
});
app.post('/api/auth/forgot', authLimiter, async (req, res) => {
  try {
    const { email } = req.body || {};
    if (!validEmail(email)) return res.status(400).json({ error: 'Valid email required' });
    const u = await one('SELECT * FROM users WHERE email = $1', [email.toLowerCase()]);
    if (u) {
      const token = crypto.randomBytes(32).toString('hex');
      const hash = crypto.createHash('sha256').update(token).digest('hex');
      const exp = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      await q('UPDATE users SET reset_token_hash = $1, reset_expires = $2 WHERE id = $3', [hash, exp, u.id]);
      await audit(u.id, u.client_id, 'PASSWORD_RESET_REQUEST', 'Password reset requested', req.ip);
      if (!isProd) return res.json({ ok: true, dev_token: token, message: 'Dev mode: use dev_token to reset (in production this is emailed).' });
    }
    res.json({ ok: true, message: 'If an account exists for that email, a reset link has been sent.' });
  } catch (e) { logErr(e); res.status(500).json({ error: emsg(e) }); }
});
app.post('/api/auth/reset', authLimiter, async (req, res) => {
  try {
    const { token, password } = req.body || {};
    if (!token || !password || password.length < 8) return res.status(400).json({ error: 'Token and password (min 8 chars) required' });
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    const u = await one('SELECT * FROM users WHERE reset_token_hash = $1', [hash]);
    if (!u || new Date(u.reset_expires) < new Date()) return res.status(400).json({ error: 'Reset token invalid or expired' });
    await q('UPDATE users SET password_hash = $1, reset_token_hash = NULL, reset_expires = NULL, failed_attempts = 0, locked_until = NULL, session_version = session_version + 1 WHERE id = $2',
      [bcrypt.hashSync(password, 10), u.id]);
    await audit(u.id, u.client_id, 'PASSWORD_RESET', 'Password reset completed', req.ip);
    res.json({ ok: true });
  } catch (e) { logErr(e); res.status(500).json({ error: emsg(e) }); }
});
app.post('/api/auth/change-password', authLimiter, requireAuth, async (req, res) => {
  const { current, next } = req.body || {};
  if (!current || !next || next.length < 8) return res.status(400).json({ error: 'Current and new password (min 8 chars) required' });
  if (!(await bcrypt.compare(current, req.user.password_hash))) return res.status(401).json({ error: 'Current password incorrect' });
  // rotate the session version → every outstanding JWT (including this one) is revoked; re-login issues a fresh one
  await q('UPDATE users SET password_hash = $1, session_version = session_version + 1 WHERE id = $2', [bcrypt.hashSync(next, 10), req.user.id]);
  await audit(req.user.id, req.user.client_id, 'PASSWORD_CHANGED', 'Password changed', req.ip);
  const hours = await sessionHours();
  const token = signToken({ ...req.user, session_version: (req.user.session_version || 0) + 1 }, hours);
  res.cookie('velcor_token', token, { httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: hours * 60 * 60 * 1000 });
  res.json({ ok: true });
});

// ---------- DASHBOARD (all figures from real DB records) ----------
app.get('/api/dashboard/stats', requireAuth, async (req, res) => {
  try {
    const cid = scopeClientId(req);
    const P = cid ? [cid] : [];
    const C = cid ? 'WHERE client_id = $1' : '';

    const clients = cid ? 1 : (await one('SELECT COUNT(*)::int AS c FROM clients')).c;
    const websites = (await one(`SELECT COUNT(*)::int AS c FROM websites ${C}`, P)).c;
    const websitesOnline = (await one(`SELECT COUNT(*)::int AS c FROM websites ${C ? C + ' AND' : 'WHERE'} status = 'Online'`, P)).c;
    const websitesSuspended = (await one(`SELECT COUNT(*)::int AS c FROM websites ${C ? C + ' AND' : 'WHERE'} status = 'Suspended'`, P)).c;
    const revenue = (await one(`SELECT COALESCE(SUM(total),0)::int AS s FROM orders ${C ? C + ' AND' : 'WHERE'} status <> 'Cancelled'`, P)).s;
    const orders = (await one(`SELECT COUNT(*)::int AS c FROM orders ${C}`, P)).c;
    const products = (await one(`SELECT COUNT(*)::int AS c FROM products ${C}`, P)).c;
    const customers = (await one(`SELECT COUNT(*)::int AS c FROM customers ${C}`, P)).c;
    const payments = (await one(`SELECT COALESCE(SUM(amount),0)::int AS s FROM payments ${C}`, P)).s;
    const visitors = (await one(`SELECT COALESCE(SUM(visitors),0)::int AS s FROM websites ${C}`, P)).s;

    // Real daily series (7/30/90 days) from the orders table — never synthetic
    const days = [7, 30, 90].includes(int(req.query.days, 30)) ? int(req.query.days, 30) : 30;
    const daily = await q(
      `SELECT to_char(created_at, 'YYYY-MM-DD') AS d,
              COALESCE(SUM(total) FILTER (WHERE status <> 'Cancelled'),0)::int AS revenue,
              COUNT(*)::int AS orders
       FROM orders ${C ? C + ' AND' : 'WHERE'} created_at >= now() - interval '${days} days'
       GROUP BY 1 ORDER BY 1`, P);
    const byDate = Object.fromEntries(daily.map(r => [r.d, r]));
    const series = [];
    for (let i = days - 1; i >= 0; i--) {
      const dt = new Date(Date.now() - i * 86400000);
      const key = dt.toISOString().slice(0, 10);
      const row = byDate[key];
      series.push({ date: dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), revenue: row ? row.revenue : 0, orders: row ? row.orders : 0 });
    }
    // Client growth: created in last 7 / 30 days (master only)
    const growth = cid ? { week: 0, month: 0 } : {
      week: (await one("SELECT COUNT(*)::int AS c FROM clients WHERE created_at >= now() - interval '7 days'")).c,
      month: (await one("SELECT COUNT(*)::int AS c FROM clients WHERE created_at >= now() - interval '30 days'")).c,
    };
    const dist = cid
      ? [{ name: 'Active', value: 1 }, { name: 'Pending', value: 0 }, { name: 'Suspended', value: 0 }]
      : (await q("SELECT status AS name, COUNT(*)::int AS value FROM clients GROUP BY status ORDER BY value DESC"));
    const topWebsites = fmtAll(await q(
      `SELECT w.*, c.name AS client_name FROM websites w LEFT JOIN clients c ON c.id = w.client_id
       ${cid ? 'WHERE w.client_id = $1' : ''} ORDER BY w.visitors DESC LIMIT 5`, P));
    const recent = fmtAll(await q(
      `SELECT a.*, u.name AS user_name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
       ${cid ? 'WHERE a.client_id = $1' : ''} ORDER BY a.id DESC LIMIT 8`, P));
    const recentClients = fmtAll(await q(`SELECT * FROM clients ${cid ? 'WHERE id = $1' : ''} ORDER BY id DESC LIMIT 5`, P));
    const orderStats = await q(`SELECT status, COUNT(*)::int AS c FROM orders ${C} GROUP BY status`, P);
    const health = {
      db: 'ok', uptime_hours: Math.round((Date.now() - STARTED) / 36000) / 10,
      migrations: (await one('SELECT COUNT(*)::int AS c FROM migrations')).c,
      api_avg_ms: Math.round((await one('SELECT COALESCE(AVG(duration_ms),0) AS a FROM api_metrics WHERE created_at >= now() - interval \'1 hour\'')).a),
    };
    res.json({ clients, websites, websitesOnline, websitesSuspended, revenue, visitors, orders, products, customers, payments, series, dist, topWebsites, recent, recentClients, orderStats, growth, health, days });
  } catch (e) { logErr(e); res.status(500).json({ error: emsg(e) }); }
});

// ---------- CLIENTS ----------
app.get('/api/clients', requireAuth, async (req, res) => {
  try {
    if (isClient(req.user)) {
      const c = await one('SELECT * FROM clients WHERE id = $1', [req.user.client_id]);
      return res.json(c ? [fmt(c)] : []);
    }
    const { page, limit, offset } = pageParams(req, 10);
    const q1 = (req.query.q || '').toLowerCase();
    const status = req.query.status || '';
    const sort = ['id','name','domain','business_type','plan','status','created_at'].includes(req.query.sort) ? req.query.sort : 'id';
    const dir = req.query.dir === 'asc' ? 'ASC' : 'DESC';
    const where = []; const args = [];
    if (q1) { args.push(`%${q1}%`); where.push(`(LOWER(name) LIKE $${args.length} OR LOWER(domain) LIKE $${args.length} OR LOWER(business_type) LIKE $${args.length})`); }
    if (status) { args.push(status); where.push(`status = $${args.length}`); }
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const total = (await one(`SELECT COUNT(*)::int AS c FROM clients ${w}`, args)).c;
    const rows = fmtAll(await q(`SELECT * FROM clients ${w} ORDER BY ${sort} ${dir} LIMIT ${limit} OFFSET ${offset}`, args));
    if (req.query.format === 'page') return res.json({ rows, total, page, limit });
    res.json(rows);
  } catch (e) { logErr(e); res.status(500).json({ error: emsg(e) }); }
});
app.post('/api/clients', requireAuth, requireRole('SUPER_ADMIN'), async (req, res) => {
  try {
    const { name, domain, business_type, plan, contact_email, phone, modules, owner_email, owner_password, owner_name } = req.body || {};
    if (!name || !domain || !validEmail(contact_email)) return res.status(400).json({ error: 'Name, domain and valid contact email required' });
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + Date.now().toString(36);
    const r = await q(
      `INSERT INTO clients (name, slug, domain, business_type, plan, status, modules, contact_email, phone)
       VALUES ($1,$2,$3,$4,$5,'Active',$6,$7,$8) RETURNING *`,
      [esc(name), slug, esc(domain), esc(business_type || 'Retail'), esc(plan || 'Starter'),
       JSON.stringify(modules && modules.length ? modules : ['orders','products','customers','payments','reports','settings']),
       contact_email, esc(phone || '')]);
    const c = r[0];
    await q('INSERT INTO websites (client_id, name, domain, status) VALUES ($1,$2,$3,\'Online\')', [c.id, name, domain]);
    await q('INSERT INTO subscriptions (client_id, plan, status, amount) VALUES ($1,$2,$3,$4)',
      [c.id, plan || 'Starter', 'Active', plan === 'Scale' ? 25000 : plan === 'Growth' ? 12500 : 5000]);
    if (owner_email && validEmail(owner_email) && owner_password && owner_password.length >= 8) {
      await q('INSERT INTO users (email, password_hash, name, role, client_id, permissions) VALUES ($1,$2,$3,\'CLIENT_OWNER\',$4,\'["*"]\')',
        [owner_email.toLowerCase(), bcrypt.hashSync(owner_password, 10), esc(owner_name || name + ' Owner'), c.id]);
    }
    await audit(req.user.id, c.id, 'CLIENT_CREATED', `${name} created`, req.ip);
    await notify(req.user.id, 'New client registered', `${name} joined VELCOR Admin System`);
    res.status(201).json(fmt(c));
  } catch (e) { logErr(e); res.status(400).json({ error: rmsg(e) }); }
});
app.get('/api/clients/:id', requireAuth, async (req, res) => {
  const c = await one('SELECT * FROM clients WHERE id = $1', [req.params.id]);
  if (!c) return res.status(404).json({ error: 'Client not found' });
  if (!assertClientAccess(req, c.id)) return res.status(403).json({ error: 'Access denied' });
  res.json(fmt(c));
});
// Client profile: summary + websites + staff + subscription + recent activity
app.get('/api/clients/:id/summary', requireAuth, async (req, res) => {
  const c = await one('SELECT * FROM clients WHERE id = $1', [req.params.id]);
  if (!c) return res.status(404).json({ error: 'Client not found' });
  if (!assertClientAccess(req, c.id)) return res.status(403).json({ error: 'Access denied' });
  const cid = c.id;
  const [orders, revenue, customers, products, websites, staff, subscription, activity] = await Promise.all([
    one('SELECT COUNT(*)::int AS c FROM orders WHERE client_id = $1', [cid]),
    one("SELECT COALESCE(SUM(total),0)::int AS s FROM orders WHERE client_id = $1 AND status <> 'Cancelled'", [cid]),
    one('SELECT COUNT(*)::int AS c FROM customers WHERE client_id = $1', [cid]),
    one('SELECT COUNT(*)::int AS c FROM products WHERE client_id = $1', [cid]),
    fmtAll(await q('SELECT * FROM websites WHERE client_id = $1 ORDER BY id', [cid])),
    one('SELECT COUNT(*)::int AS c FROM users WHERE client_id = $1', [cid]),
    one('SELECT * FROM subscriptions WHERE client_id = $1 ORDER BY id DESC LIMIT 1', [cid]),
    fmtAll(await q('SELECT a.*, u.name AS user_name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id WHERE a.client_id = $1 ORDER BY a.id DESC LIMIT 10', [cid])),
  ]);
  res.json({ client: fmt(c), orders: orders.c, revenue: revenue.s, customers: customers.c, products: products.c, websites, staff: staff.c, subscription: fmt(subscription), activity });
});
app.put('/api/clients/:id', requireAuth, async (req, res) => {
  const c = await one('SELECT * FROM clients WHERE id = $1', [req.params.id]);
  if (!c) return res.status(404).json({ error: 'Client not found' });
  if (!assertClientAccess(req, c.id)) return res.status(403).json({ error: 'Access denied' });
  if (isClient(req.user) && req.user.role !== 'CLIENT_OWNER') return res.status(403).json({ error: 'Insufficient permissions' });
  const { name, domain, business_type, plan, contact_email, phone, modules, status } = req.body || {};
  if (contact_email !== undefined && contact_email !== null && contact_email !== '' && !validEmail(contact_email)) {
    return res.status(400).json({ error: 'Valid contact email required' });
  }
  const master = isMaster(req.user);
  const allowedStatus = master ? (status || c.status) : c.status;      // status is master-managed
  const allowedPlan = master ? (plan || c.plan) : c.plan;              // plan/billing is master-managed
  const updated = await q(
    `UPDATE clients SET name = $1, domain = $2, business_type = $3, plan = $4, contact_email = $5, phone = $6, modules = $7, status = $8
     WHERE id = $9 RETURNING *`,
    [esc(name || c.name), esc(domain || c.domain), esc(business_type || c.business_type), esc(allowedPlan),
     contact_email || c.contact_email, esc(phone || c.phone),
     JSON.stringify(modules && modules.length ? modules : arr(c.modules, [])), allowedStatus, c.id]);
  await audit(req.user.id, c.id, 'CLIENT_UPDATED', `${c.name} updated`, req.ip);
  res.json(fmt(updated[0]));
});
app.post('/api/clients/:id/suspend', requireAuth, requireRole('SUPER_ADMIN', 'VELCOR_STAFF'), async (req, res) => {
  const id = Number(req.params.id);
  const c = await one('SELECT * FROM clients WHERE id = $1', [id]);
  if (!c) return res.status(404).json({ error: 'Client not found' });
  await q("UPDATE clients SET status = 'Suspended' WHERE id = $1", [id]);
  await audit(req.user.id, id, 'CLIENT_SUSPENDED', `${c.name} suspended`, req.ip);
  res.json({ ok: true });
});
app.post('/api/clients/:id/reactivate', requireAuth, requireRole('SUPER_ADMIN', 'VELCOR_STAFF'), async (req, res) => {
  const id = Number(req.params.id);
  const c = await one('SELECT * FROM clients WHERE id = $1', [id]);
  if (!c) return res.status(404).json({ error: 'Client not found' });
  await q("UPDATE clients SET status = 'Active' WHERE id = $1", [id]);
  await audit(req.user.id, id, 'CLIENT_REACTIVATED', `${c.name} reactivated`, req.ip);
  res.json({ ok: true });
});
app.delete('/api/clients/:id', requireAuth, requireRole('SUPER_ADMIN'), async (req, res) => {
  const id = Number(req.params.id);
  const c = await one('SELECT * FROM clients WHERE id = $1', [id]);
  if (!c) return res.status(404).json({ error: 'Client not found' });
  await q('DELETE FROM clients WHERE id = $1', [id]);
  await audit(req.user.id, id, 'CLIENT_DELETED', `${c.name} deleted`, req.ip);
  res.json({ ok: true });
});

// ---------- SUBSCRIPTIONS / SERVICE PLANS ----------
app.get('/api/subscriptions', requireAuth, async (req, res) => {
  const cid = scopeClientId(req);
  const rows = fmtAll(await q(
    `SELECT s.*, c.name AS client_name FROM subscriptions s LEFT JOIN clients c ON c.id = s.client_id
     ${cid ? 'WHERE s.client_id = $1' : ''} ORDER BY s.id DESC`, cid ? [cid] : []));
  res.json(rows);
});
app.post('/api/subscriptions', requireAuth, requireRole('SUPER_ADMIN'), async (req, res) => {
  const { client_id, plan, amount, expires_at } = req.body || {};
  if (!client_id) return res.status(400).json({ error: 'client_id required' });
  const r = await q('INSERT INTO subscriptions (client_id, plan, status, amount, expires_at) VALUES ($1,$2,\'Active\',$3,$4) RETURNING *',
    [Number(client_id), esc(plan || 'Starter'), int(amount, 0), expires_at || null]);
  await audit(req.user.id, Number(client_id), 'SUBSCRIPTION_CREATED', `${plan || 'Starter'} plan started`, req.ip);
  res.status(201).json(fmt(r[0]));
});
app.put('/api/subscriptions/:id', requireAuth, requireRole('SUPER_ADMIN'), async (req, res) => {
  const s = await one('SELECT * FROM subscriptions WHERE id = $1', [req.params.id]);
  if (!s) return res.status(404).json({ error: 'Subscription not found' });
  const { plan, status, amount, expires_at } = req.body || {};
  if (plan && !['Starter', 'Growth', 'Scale'].includes(plan)) return res.status(400).json({ error: 'Invalid plan' });
  if (status && !['Active', 'Trial', 'Suspended', 'Cancelled'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
  const r = await q('UPDATE subscriptions SET plan = $1, status = $2, amount = $3, expires_at = $4 WHERE id = $5 RETURNING *',
    [esc(plan || s.plan), esc(status || s.status), int(amount, s.amount), expires_at ?? s.expires_at, s.id]);
  await audit(req.user.id, s.client_id, 'SUBSCRIPTION_UPDATED', `Plan → ${plan || s.plan} (${status || s.status})`, req.ip);
  res.json(fmt(r[0]));
});

// ---------- WEBSITES ----------
app.get('/api/websites', requireAuth, async (req, res) => {
  const cid = scopeClientId(req);
  const rows = fmtAll(await q(
    `SELECT w.*, c.name AS client_name FROM websites w LEFT JOIN clients c ON c.id = w.client_id
     ${cid ? 'WHERE w.client_id = $1' : ''} ORDER BY w.id DESC`, cid ? [cid] : []));
  res.json(rows);
});
app.post('/api/websites', requireAuth, requireRole('SUPER_ADMIN', 'VELCOR_STAFF', 'CLIENT_OWNER'), async (req, res) => {
  let { client_id, name, domain, status, modules } = req.body || {};
  if (!name || !domain) return res.status(400).json({ error: 'Name and domain required' });
  if (isClient(req.user)) client_id = req.user.client_id;
  if (!client_id) return res.status(400).json({ error: 'client_id required' });
  if (!assertClientAccess(req, client_id)) return res.status(403).json({ error: 'Access denied' });
  const r = await q('INSERT INTO websites (client_id, name, domain, status, modules) VALUES ($1,$2,$3,$4,$5) RETURNING *',
    [Number(client_id), esc(name), esc(domain), esc(status || 'Online'), JSON.stringify(modules || [])]);
  await audit(req.user.id, Number(client_id), 'WEBSITE_CREATED', `${name} created`, req.ip);
  res.status(201).json(fmt(r[0]));
});
app.get('/api/websites/:id', requireAuth, async (req, res) => {
  const w = await one('SELECT * FROM websites WHERE id = $1', [req.params.id]);
  if (!w) return res.status(404).json({ error: 'Website not found' });
  if (!assertClientAccess(req, w.client_id)) return res.status(403).json({ error: 'Access denied' });
  res.json(fmt(w));
});
app.put('/api/websites/:id', requireAuth, requireRole('SUPER_ADMIN', 'VELCOR_STAFF', 'CLIENT_OWNER'), async (req, res) => {
  const w = await one('SELECT * FROM websites WHERE id = $1', [req.params.id]);
  if (!w) return res.status(404).json({ error: 'Website not found' });
  if (!assertClientAccess(req, w.client_id)) return res.status(403).json({ error: 'Access denied' });
  const { name, domain, status, visitors, revenue, growth, config, modules } = req.body || {};
  // client admins edit identity/config/modules only — status and analytics are master-managed
  const master = isMaster(req.user);
  const r = await q(
    `UPDATE websites SET name = $1, domain = $2, status = $3, visitors = $4, revenue = $5, growth = $6, config = $7, modules = $8
     WHERE id = $9 RETURNING *`,
    [esc(name || w.name), esc(domain || w.domain), master ? esc(status || w.status) : w.status,
     master ? int(visitors, w.visitors) : w.visitors, master ? int(revenue, w.revenue) : w.revenue,
     master ? Number(growth ?? w.growth) : w.growth,
     JSON.stringify(config ?? arr(w.config, {})), JSON.stringify(modules ?? arr(w.modules, [])), w.id]);
  await audit(req.user.id, w.client_id, 'WEBSITE_UPDATED', `${w.name} updated`, req.ip);
  res.json(fmt(r[0]));
});
app.get('/api/websites/:id/activity', requireAuth, async (req, res) => {
  const w = await one('SELECT * FROM websites WHERE id = $1', [req.params.id]);
  if (!w) return res.status(404).json({ error: 'Website not found' });
  if (!assertClientAccess(req, w.client_id)) return res.status(403).json({ error: 'Access denied' });
  const rows = fmtAll(await q(
    `SELECT * FROM audit_logs WHERE client_id = $1 AND (details LIKE '%' || $2 || '%' OR action LIKE 'WEBSITE%')
     ORDER BY id DESC LIMIT 20`, [w.client_id, w.name]));
  res.json(rows);
});
app.delete('/api/websites/:id', requireAuth, requireRole('SUPER_ADMIN', 'VELCOR_STAFF', 'CLIENT_OWNER'), async (req, res) => {
  const w = await one('SELECT * FROM websites WHERE id = $1', [req.params.id]);
  if (!w) return res.status(404).json({ error: 'Website not found' });
  if (!assertClientAccess(req, w.client_id)) return res.status(403).json({ error: 'Access denied' });
  await q('DELETE FROM websites WHERE id = $1', [w.id]);
  await audit(req.user.id, w.client_id, 'WEBSITE_DELETED', `${w.name} deleted`, req.ip);
  res.json({ ok: true });
});

// ---------- ORDERS (7 statuses, pickup/delivery, items, history) ----------
app.get('/api/orders', requireAuth, requirePerm('orders:view'), async (req, res) => {
  try {
    const cid = scopeClientId(req);
    const { page, limit, offset } = pageParams(req, 25);
    const where = []; const args = [];
    if (cid) { args.push(cid); where.push(`o.client_id = $${args.length}`); }
    if (req.query.status) { args.push(req.query.status); where.push(`o.status = $${args.length}`); }
    if (req.query.fulfillment) { args.push(req.query.fulfillment); where.push(`o.fulfillment = $${args.length}`); }
    if (req.query.q) { args.push(`%${String(req.query.q).toLowerCase()}%`); where.push(`(LOWER(o.ref) LIKE $${args.length} OR LOWER(o.customer_name) LIKE $${args.length})`); }
    if (req.query.from) {
      if (!validDate(req.query.from)) return res.status(400).json({ error: 'Invalid date — expected YYYY-MM-DD' });
      args.push(req.query.from); where.push(`o.created_at >= $${args.length}::date`);
    }
    if (req.query.to) {
      if (!validDate(req.query.to)) return res.status(400).json({ error: 'Invalid date — expected YYYY-MM-DD' });
      args.push(req.query.to); where.push(`o.created_at < ($${args.length}::date + interval '1 day')`);
    }
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const total = (await one(`SELECT COUNT(*)::int AS c FROM orders o ${w}`, args)).c;
    const rows = fmtAll(await q(
      `SELECT o.*, c.name AS client_name,
              (SELECT COUNT(*)::int FROM order_items oi WHERE oi.order_id = o.id) AS items_count
       FROM orders o LEFT JOIN clients c ON c.id = o.client_id
       ${w} ORDER BY o.id DESC LIMIT ${limit} OFFSET ${offset}`, args));
    res.json({ rows, total, page, limit });
  } catch (e) { logErr(e); res.status(500).json({ error: emsg(e) }); }
});
app.get('/api/orders/:id', requireAuth, requirePerm('orders:view'), async (req, res) => {
  const o = await one('SELECT o.*, c.name AS client_name FROM orders o LEFT JOIN clients c ON c.id = o.client_id WHERE o.id = $1', [req.params.id]);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  if (!assertClientAccess(req, o.client_id)) return res.status(403).json({ error: 'Access denied' });
  const items = await q('SELECT oi.*, p.image AS product_image FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id WHERE oi.order_id = $1 ORDER BY oi.id', [o.id]);
  const history = fmtAll(await q(
    `SELECT e.*, u.name AS user_name FROM order_events e LEFT JOIN users u ON u.id = e.user_id
     WHERE e.order_id = $1 ORDER BY e.id`, [o.id]));
  const payments = fmtAll(await q('SELECT * FROM payments WHERE order_id = $1 ORDER BY id', [o.id]));
  res.json({ ...fmt(o), items, history, payments });
});
app.post('/api/orders', requireAuth, requirePerm('orders:create'), async (req, res) => {
  try {
    let { client_id, customer_name, customer_email, items, status, fulfillment, address, scheduled_for, customer_id, website_id } = req.body || {};
    if (isClient(req.user)) client_id = req.user.client_id;
    if (!client_id) return res.status(400).json({ error: 'client_id required' });
    if (!assertClientAccess(req, client_id)) return res.status(403).json({ error: 'Access denied' });
    if (website_id) {
      const w = await one('SELECT client_id FROM websites WHERE id = $1', [int(website_id)]);
      if (!w || Number(w.client_id) !== Number(client_id)) return res.status(403).json({ error: 'Website does not belong to this client' });
    }
    const cleanItems = (Array.isArray(items) ? items : []).filter(it => it && it.name).map(it => ({
      name: esc(it.name, 200), qty: Math.max(1, int(it.qty, 1)), price: Math.max(0, int(it.price, 0)), product_id: it.product_id ? int(it.product_id) : null
    }));
    if (!cleanItems.length && !customer_name) return res.status(400).json({ error: 'Customer name and at least one item required' });
    const total = cleanItems.reduce((s, it) => s + it.qty * it.price, 0);
    // collision-safe reference: timestamp + randomness, retried on the unlikely clash
    let o = null;
    for (let attempt = 0; attempt < 4 && !o; attempt++) {
      const ref = 'EVT-' + Date.now().toString(36).toUpperCase() + String.fromCharCode(65 + Math.floor(Math.random() * 26)) + attempt;
      try {
        o = (await q(
          `INSERT INTO orders (client_id, ref, customer_name, customer_email, items, total, status, fulfillment, address, scheduled_for, customer_id, website_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
          [Number(client_id), ref, esc(customer_name || 'Walk-in'), esc(customer_email || ''), JSON.stringify(cleanItems), total,
           ORDER_STATUSES.includes(status) ? status : 'Pending', fulfillment === 'delivery' ? 'delivery' : 'pickup',
           esc(address || ''), scheduled_for || null, customer_id ? int(customer_id) : null, website_id ? int(website_id) : null]))[0];
      } catch (e) { if (e.code !== '23505') throw e; }
    }
    if (!o) throw new Error('Could not allocate order reference');
    for (const it of cleanItems) {
      await q('INSERT INTO order_items (order_id, product_id, name, qty, price) VALUES ($1,$2,$3,$4,$5)',
        [o.id, it.product_id, it.name, it.qty, it.price]);
    }
    await q('INSERT INTO order_events (order_id, from_status, to_status, note, user_id) VALUES ($1,NULL,$2,$3,$4)',
      [o.id, o.status, 'Order placed', req.user.id]);
    await audit(req.user.id, Number(client_id), 'ORDER_CREATED', `Order ${o.ref} created`, req.ip);
    res.status(201).json(fmt(o));
  } catch (e) { logErr(e); res.status(400).json({ error: rmsg(e) }); }
});
app.put('/api/orders/:id/status', requireAuth, requirePerm('orders:update'), async (req, res) => {
  const o = await one('SELECT * FROM orders WHERE id = $1', [req.params.id]);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  if (!assertClientAccess(req, o.client_id)) return res.status(403).json({ error: 'Access denied' });
  const { status, note } = req.body || {};
  if (!ORDER_STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status' });
  await q('UPDATE orders SET status = $1, updated_at = now() WHERE id = $2', [status, o.id]);
  await q('INSERT INTO order_events (order_id, from_status, to_status, note, user_id) VALUES ($1,$2,$3,$4,$5)',
    [o.id, o.status, status, esc(note || `Status set to ${status}`, 300), req.user.id]);
  await audit(req.user.id, o.client_id, 'ORDER_STATUS', `Order ${o.ref} → ${status}`, req.ip);
  res.json(fmt(await one('SELECT * FROM orders WHERE id = $1', [o.id])));
});
app.put('/api/orders/:id', requireAuth, requirePerm('orders:update'), async (req, res) => {
  const o = await one('SELECT * FROM orders WHERE id = $1', [req.params.id]);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  if (!assertClientAccess(req, o.client_id)) return res.status(403).json({ error: 'Access denied' });
  const { fulfillment, address, scheduled_for, customer_name, customer_email } = req.body || {};
  const r = await q(
    `UPDATE orders SET fulfillment = $1, address = $2, scheduled_for = $3, customer_name = $4, customer_email = $5, updated_at = now()
     WHERE id = $6 RETURNING *`,
    [fulfillment === 'delivery' ? 'delivery' : 'pickup', esc(address ?? o.address), scheduled_for ?? o.scheduled_for,
     esc(customer_name || o.customer_name), esc(customer_email ?? o.customer_email), o.id]);
  await audit(req.user.id, o.client_id, 'ORDER_UPDATED', `Order ${o.ref} updated`, req.ip);
  res.json(fmt(r[0]));
});
app.delete('/api/orders/:id', requireAuth, requirePerm('orders:delete'), async (req, res) => {
  const o = await one('SELECT * FROM orders WHERE id = $1', [req.params.id]);
  if (!o) return res.status(404).json({ error: 'Order not found' });
  if (!assertClientAccess(req, o.client_id)) return res.status(403).json({ error: 'Access denied' });
  await q('DELETE FROM orders WHERE id = $1', [o.id]);
  await audit(req.user.id, o.client_id, 'ORDER_DELETED', `Order ${o.ref} deleted`, req.ip);
  res.json({ ok: true });
});

// ---------- CATEGORIES ----------
app.get('/api/categories', requireAuth, requirePerm('products:view'), async (req, res) => {
  const cid = scopeClientId(req);
  const rows = await q(
    `SELECT cat.*, COUNT(p.id)::int AS products FROM categories cat LEFT JOIN products p ON p.category_id = cat.id
     ${cid ? 'WHERE cat.client_id = $1' : ''} GROUP BY cat.id ORDER BY cat.name`, cid ? [cid] : []);
  res.json(rows);
});
app.post('/api/categories', requireAuth, requirePerm('products:create'), async (req, res) => {
  let { client_id, name } = req.body || {};
  if (isClient(req.user)) client_id = req.user.client_id;
  if (!client_id || !name) return res.status(400).json({ error: 'client_id and name required' });
  if (!assertClientAccess(req, client_id)) return res.status(403).json({ error: 'Access denied' });
  try {
    const r = await q('INSERT INTO categories (client_id, name) VALUES ($1,$2) RETURNING *', [Number(client_id), esc(name, 100)]);
    await audit(req.user.id, Number(client_id), 'CATEGORY_CREATED', `${name} added`, req.ip);
    res.status(201).json(r[0]);
  } catch (e) { res.status(400).json({ error: e.code === '23505' ? 'Category already exists' : e.message }); }
});
app.delete('/api/categories/:id', requireAuth, requirePerm('products:delete'), async (req, res) => {
  const cat = await one('SELECT * FROM categories WHERE id = $1', [req.params.id]);
  if (!cat) return res.status(404).json({ error: 'Category not found' });
  if (!assertClientAccess(req, cat.client_id)) return res.status(403).json({ error: 'Access denied' });
  await q('DELETE FROM categories WHERE id = $1', [cat.id]);
  await audit(req.user.id, cat.client_id, 'CATEGORY_DELETED', `${cat.name} deleted`, req.ip);
  res.json({ ok: true });
});

// ---------- PRODUCTS (with images, description, availability) ----------
app.get('/api/products', requireAuth, requirePerm('products:view'), async (req, res) => {
  const cid = scopeClientId(req);
  const paged = req.query.format === 'page';
  const { page, limit, offset } = pageParams(req, 15);
  const where = []; const args = [];
  if (cid) { args.push(cid); where.push(`p.client_id = $${args.length}`); }
  if (req.query.category) { args.push(req.query.category); where.push(`p.category = $${args.length}`); }
  if (req.query.q) { args.push(`%${String(req.query.q).toLowerCase()}%`); where.push(`(LOWER(p.name) LIKE $${args.length} OR LOWER(p.sku) LIKE $${args.length})`); }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  if (paged) {
    const total = (await one(`SELECT COUNT(*)::int AS c FROM products p ${w}`, args)).c;
    const rows = fmtAll(await q(
      `SELECT p.*, c.name AS client_name FROM products p LEFT JOIN clients c ON c.id = p.client_id ${w}
       ORDER BY p.id DESC LIMIT ${limit} OFFSET ${offset}`, args));
    return res.json({ rows, total, page, limit });
  }
  const rows = fmtAll(await q(
    `SELECT p.*, c.name AS client_name FROM products p LEFT JOIN clients c ON c.id = p.client_id ${w} ORDER BY p.id DESC LIMIT 500`, args));
  res.json(rows);
});
app.post('/api/products', requireAuth, requirePerm('products:create'), async (req, res) => {
  let { client_id, name, sku, price, stock, category, status, description, image, available, category_id } = req.body || {};
  if (!name || !sku || price === undefined) return res.status(400).json({ error: 'Name, SKU and price required' });
  if (isClient(req.user)) client_id = req.user.client_id;
  if (!client_id) return res.status(400).json({ error: 'client_id required' });
  if (!assertClientAccess(req, client_id)) return res.status(403).json({ error: 'Access denied' });
  let r;
  try {
    r = await q(
      `INSERT INTO products (client_id, name, sku, price, stock, category, status, description, image, available, category_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [Number(client_id), esc(name), esc(sku), int(price), int(stock), esc(category || 'General'), esc(status || 'Active'),
       esc(description || '', 2000), esc(image || '', 500), available !== false, category_id ? int(category_id) : null]);
  } catch (e) {
    if (e.code === '23505') return res.status(400).json({ error: 'A product with this SKU already exists for this client' });
    throw e;
  }
  await audit(req.user.id, Number(client_id), 'PRODUCT_CREATED', `${name} created`, req.ip);
  res.status(201).json(fmt(r[0]));
});
app.get('/api/products/:id', requireAuth, requirePerm('products:view'), async (req, res) => {
  const p = await one('SELECT * FROM products WHERE id = $1', [req.params.id]);
  if (!p) return res.status(404).json({ error: 'Product not found' });
  if (!assertClientAccess(req, p.client_id)) return res.status(403).json({ error: 'Access denied' });
  res.json(fmt(p));
});
app.put('/api/products/:id', requireAuth, requirePerm('products:update'), async (req, res) => {
  const p = await one('SELECT * FROM products WHERE id = $1', [req.params.id]);
  if (!p) return res.status(404).json({ error: 'Product not found' });
  if (!assertClientAccess(req, p.client_id)) return res.status(403).json({ error: 'Access denied' });
  const { name, sku, price, stock, category, status, description, image, available, category_id } = req.body || {};
  const r = await q(
    `UPDATE products SET name = $1, sku = $2, price = $3, stock = $4, category = $5, status = $6, description = $7, image = $8, available = $9, category_id = $10
     WHERE id = $11 RETURNING *`,
    [esc(name || p.name), esc(sku || p.sku), int(price, p.price), int(stock, p.stock), esc(category || p.category),
     esc(status || p.status), esc(description ?? p.description, 2000), esc(image ?? p.image, 500),
     available === undefined ? p.available : !!available, category_id === undefined ? p.category_id : (category_id ? int(category_id) : null), p.id]);
  await audit(req.user.id, p.client_id, 'PRODUCT_UPDATED', `${p.name} updated`, req.ip);
  res.json(fmt(r[0]));
});
app.delete('/api/products/:id', requireAuth, requirePerm('products:delete'), async (req, res) => {
  const p = await one('SELECT * FROM products WHERE id = $1', [req.params.id]);
  if (!p) return res.status(404).json({ error: 'Product not found' });
  if (!assertClientAccess(req, p.client_id)) return res.status(403).json({ error: 'Access denied' });
  await q('DELETE FROM products WHERE id = $1', [p.id]);
  await audit(req.user.id, p.client_id, 'PRODUCT_DELETED', `${p.name} deleted`, req.ip);
  res.json({ ok: true });
});

// ---------- IMAGE UPLOAD (real file write, served from /uploads) ----------
const IMAGE_EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' }; // no SVG: executable markup
app.post('/api/upload', requireAuth, async (req, res) => {
  try {
    const { data, filename } = req.body || {};
    if (!data || typeof data !== 'string' || !data.startsWith('data:image/')) {
      return res.status(400).json({ error: 'data must be a base64 data URL (data:image/...)' });
    }
    const mime = data.slice(5, data.indexOf(';'));
    if (!IMAGE_EXT[mime]) return res.status(400).json({ error: 'Unsupported image type' });
    const b64 = data.slice(data.indexOf(',') + 1);
    const buf = Buffer.from(b64, 'base64');
    if (buf.length > 4 * 1024 * 1024) return res.status(400).json({ error: 'Image too large (max 4MB)' });
    const name = (crypto.randomBytes(8).toString('hex')) + IMAGE_EXT[mime];
    fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
    await audit(req.user.id, req.user.client_id, 'FILE_UPLOADED', `Image ${filename || name} uploaded`, req.ip);
    res.status(201).json({ url: '/uploads/' + name, size: buf.length });
  } catch (e) { logErr(e); res.status(500).json({ error: emsg(e) }); }
});

// ---------- CUSTOMERS (profiles + order history) ----------
app.get('/api/customers', requireAuth, requirePerm('customers:view'), async (req, res) => {
  const cid = scopeClientId(req);
  const paged = req.query.format === 'page';
  const { page, limit, offset } = pageParams(req, 15);
  const where = []; const args = [];
  if (cid) { args.push(cid); where.push(`cu.client_id = $${args.length}`); }
  if (req.query.q) { args.push(`%${String(req.query.q).toLowerCase()}%`); where.push(`(LOWER(cu.name) LIKE $${args.length} OR LOWER(cu.email) LIKE $${args.length} OR LOWER(cu.phone) LIKE $${args.length})`); }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  if (paged) {
    const total = (await one(`SELECT COUNT(*)::int AS c FROM customers cu ${w}`, args)).c;
    const rows = fmtAll(await q(
      `SELECT cu.*, c.name AS client_name FROM customers cu LEFT JOIN clients c ON c.id = cu.client_id ${w}
       ORDER BY cu.id DESC LIMIT ${limit} OFFSET ${offset}`, args));
    return res.json({ rows, total, page, limit });
  }
  const rows = fmtAll(await q(
    `SELECT cu.*, c.name AS client_name FROM customers cu LEFT JOIN clients c ON c.id = cu.client_id ${w} ORDER BY cu.id DESC LIMIT 500`, args));
  res.json(rows);
});
app.get('/api/customers/:id', requireAuth, requirePerm('customers:view'), async (req, res) => {
  const cu = await one('SELECT * FROM customers WHERE id = $1', [req.params.id]);
  if (!cu) return res.status(404).json({ error: 'Customer not found' });
  if (!assertClientAccess(req, cu.client_id)) return res.status(403).json({ error: 'Access denied' });
  const orders = fmtAll(await q(
    `SELECT id, ref, total, status, fulfillment, created_at FROM orders
     WHERE customer_id = $1 OR (client_id = $2 AND LOWER(customer_email) = LOWER($3))
     ORDER BY id DESC LIMIT 50`, [cu.id, cu.client_id, cu.email]));
  res.json({ ...fmt(cu), orders });
});
app.post('/api/customers', requireAuth, requirePerm('customers:update'), async (req, res) => {
  let { client_id, name, email, phone, notes } = req.body || {};
  if (!name || !validEmail(email)) return res.status(400).json({ error: 'Name and valid email required' });
  if (isClient(req.user)) client_id = req.user.client_id;
  if (!client_id) return res.status(400).json({ error: 'client_id required' });
  if (!assertClientAccess(req, client_id)) return res.status(403).json({ error: 'Access denied' });
  const existing = await one('SELECT id FROM customers WHERE client_id = $1 AND LOWER(email) = $2', [Number(client_id), email.toLowerCase()]);
  if (existing) return res.status(400).json({ error: 'A customer with this email already exists' });
  const r = await q('INSERT INTO customers (client_id, name, email, phone) VALUES ($1,$2,$3,$4) RETURNING *',
    [Number(client_id), esc(name), email.toLowerCase(), esc(phone || '')]);
  await audit(req.user.id, Number(client_id), 'CUSTOMER_CREATED', `${name} added`, req.ip);
  res.status(201).json(fmt(r[0]));
});
app.put('/api/customers/:id', requireAuth, requirePerm('customers:update'), async (req, res) => {
  const cu = await one('SELECT * FROM customers WHERE id = $1', [req.params.id]);
  if (!cu) return res.status(404).json({ error: 'Customer not found' });
  if (!assertClientAccess(req, cu.client_id)) return res.status(403).json({ error: 'Access denied' });
  const { name, email, phone } = req.body || {};
  const nextEmail = (email || cu.email).toLowerCase();
  if (!validEmail(nextEmail)) return res.status(400).json({ error: 'Valid email required' });
  if (nextEmail !== cu.email) {
    const dup = await one('SELECT id FROM customers WHERE client_id = $1 AND LOWER(email) = $2 AND id <> $3', [cu.client_id, nextEmail, cu.id]);
    if (dup) return res.status(400).json({ error: 'A customer with this email already exists' });
  }
  const r = await q('UPDATE customers SET name = $1, email = $2, phone = $3 WHERE id = $4 RETURNING *',
    [esc(name || cu.name), nextEmail, esc(phone ?? cu.phone), cu.id]);
  await audit(req.user.id, cu.client_id, 'CUSTOMER_UPDATED', `${cu.name} updated`, req.ip);
  res.json(fmt(r[0]));
});
app.delete('/api/customers/:id', requireAuth, requirePerm('customers:update'), async (req, res) => {
  const cu = await one('SELECT * FROM customers WHERE id = $1', [req.params.id]);
  if (!cu) return res.status(404).json({ error: 'Customer not found' });
  if (!assertClientAccess(req, cu.client_id)) return res.status(403).json({ error: 'Access denied' });
  await q('DELETE FROM customers WHERE id = $1', [cu.id]);
  await audit(req.user.id, cu.client_id, 'CUSTOMER_DELETED', `${cu.name} deleted`, req.ip);
  res.json({ ok: true });
});

// ---------- PAYMENTS (manual records only — no gateway simulation) ----------
app.get('/api/payments', requireAuth, requirePerm('payments:view'), async (req, res) => {
  const cid = scopeClientId(req);
  const paged = req.query.format === 'page';
  const { page, limit, offset } = pageParams(req, 15);
  const where = []; const args = [];
  if (cid) { args.push(cid); where.push(`p.client_id = $${args.length}`); }
  if (req.query.status) { args.push(req.query.status); where.push(`p.status = $${args.length}`); }
  if (req.query.refund_status) { args.push(req.query.refund_status); where.push(`p.refund_status = $${args.length}`); }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const FROM = `FROM payments p LEFT JOIN clients c ON c.id = p.client_id LEFT JOIN orders o ON o.id = p.order_id ${w}`;
  if (paged) {
    const total = (await one(`SELECT COUNT(*)::int AS c ${FROM}`, args)).c;
    const rows = fmtAll(await q(
      `SELECT p.*, c.name AS client_name, o.ref AS order_ref ${FROM} ORDER BY p.id DESC LIMIT ${limit} OFFSET ${offset}`, args));
    return res.json({ rows, total, page, limit });
  }
  const rows = fmtAll(await q(
    `SELECT p.*, c.name AS client_name, o.ref AS order_ref ${FROM} ORDER BY p.id DESC LIMIT 500`, args));
  res.json(rows);
});
app.post('/api/payments', requireAuth, requirePerm('payments:update'), async (req, res) => {
  let { client_id, amount, method, status, order_id, transaction_ref, refund_status } = req.body || {};
  if (amount === undefined || !Number.isFinite(Number(amount)) || Number(amount) <= 0) return res.status(400).json({ error: 'Positive amount required' });
  if (isClient(req.user)) client_id = req.user.client_id;
  if (!client_id) return res.status(400).json({ error: 'client_id required' });
  if (!assertClientAccess(req, client_id)) return res.status(403).json({ error: 'Access denied' });
  const r = await q(
    `INSERT INTO payments (client_id, order_id, amount, method, status, transaction_ref, refund_status, gateway)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'Manual') RETURNING *`,
    [Number(client_id), order_id ? int(order_id) : null, Number(amount), esc(method || 'M-Pesa'),
     ['Paid','Pending','Failed'].includes(status) ? status : 'Paid', esc(transaction_ref || '', 100),
     ['none','requested','refunded'].includes(refund_status) ? refund_status : 'none']);
  await audit(req.user.id, Number(client_id), 'PAYMENT_RECORDED', `KSh ${Number(amount).toLocaleString()} recorded`, req.ip);
  res.status(201).json(fmt(r[0]));
});
app.get('/api/payments/:id', requireAuth, requirePerm('payments:view'), async (req, res) => {
  const p = await one('SELECT p.*, o.ref AS order_ref FROM payments p LEFT JOIN orders o ON o.id = p.order_id WHERE p.id = $1', [req.params.id]);
  if (!p) return res.status(404).json({ error: 'Payment not found' });
  if (!assertClientAccess(req, p.client_id)) return res.status(403).json({ error: 'Access denied' });
  res.json(fmt(p));
});
app.put('/api/payments/:id/refund', requireAuth, requirePerm('payments:update'), async (req, res) => {
  const p = await one('SELECT * FROM payments WHERE id = $1', [req.params.id]);
  if (!p) return res.status(404).json({ error: 'Payment not found' });
  if (!assertClientAccess(req, p.client_id)) return res.status(403).json({ error: 'Access denied' });
  const { refund_status } = req.body || {};
  if (!['none','requested','refunded'].includes(refund_status)) return res.status(400).json({ error: 'Invalid refund status' });
  const r = await q('UPDATE payments SET refund_status = $1 WHERE id = $2 RETURNING *', [refund_status, p.id]);
  await audit(req.user.id, p.client_id, 'PAYMENT_REFUND', `Payment #${p.id} refund → ${refund_status}`, req.ip);
  res.json(fmt(r[0]));
});

// ---------- BOOKINGS (service businesses) ----------
app.get('/api/bookings', requireAuth, requirePerm('bookings:view'), async (req, res) => {
  const cid = scopeClientId(req);
  const where = []; const args = [];
  if (cid) { args.push(cid); where.push(`b.client_id = $${args.length}`); }
  if (req.query.status) { args.push(req.query.status); where.push(`b.status = $${args.length}`); }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const rows = fmtAll(await q(
    `SELECT b.*, c.name AS client_name FROM bookings b LEFT JOIN clients c ON c.id = b.client_id
     ${w} ORDER BY b.scheduled_at`, args));
  res.json(rows);
});
app.post('/api/bookings', requireAuth, requirePerm('bookings:update'), async (req, res) => {
  let { client_id, customer_name, customer_contact, service, scheduled_at, notes } = req.body || {};
  if (isClient(req.user)) client_id = req.user.client_id;
  if (!client_id || !customer_name || !service || !scheduled_at) return res.status(400).json({ error: 'client_id, customer, service and date required' });
  if (!assertClientAccess(req, client_id)) return res.status(403).json({ error: 'Access denied' });
  const r = await q(
    `INSERT INTO bookings (client_id, customer_name, customer_contact, service, scheduled_at, status, notes)
     VALUES ($1,$2,$3,$4,$5,'Pending',$6) RETURNING *`,
    [Number(client_id), esc(customer_name), esc(customer_contact || ''), esc(service), scheduled_at, esc(notes || '', 500)]);
  await audit(req.user.id, Number(client_id), 'BOOKING_CREATED', `${service} booking for ${customer_name}`, req.ip);
  res.status(201).json(fmt(r[0]));
});
app.get('/api/bookings/:id', requireAuth, requirePerm('bookings:view'), async (req, res) => {
  const b = await one('SELECT * FROM bookings WHERE id = $1', [req.params.id]);
  if (!b) return res.status(404).json({ error: 'Booking not found' });
  if (!assertClientAccess(req, b.client_id)) return res.status(403).json({ error: 'Access denied' });
  res.json(fmt(b));
});
app.put('/api/bookings/:id', requireAuth, requirePerm('bookings:update'), async (req, res) => {
  const b = await one('SELECT * FROM bookings WHERE id = $1', [req.params.id]);
  if (!b) return res.status(404).json({ error: 'Booking not found' });
  if (!assertClientAccess(req, b.client_id)) return res.status(403).json({ error: 'Access denied' });
  const { status, service, scheduled_at, notes, customer_name, customer_contact } = req.body || {};
  const r = await q(
    `UPDATE bookings SET status = $1, service = $2, scheduled_at = $3, notes = $4, customer_name = $5, customer_contact = $6
     WHERE id = $7 RETURNING *`,
    [['Pending','Confirmed','Completed','Cancelled'].includes(status) ? status : b.status, esc(service || b.service),
     scheduled_at || b.scheduled_at, esc(notes ?? b.notes, 500), esc(customer_name || b.customer_name),
     esc(customer_contact ?? b.customer_contact), b.id]);
  await audit(req.user.id, b.client_id, 'BOOKING_UPDATED', `Booking #${b.id} → ${status || b.status}`, req.ip);
  res.json(fmt(r[0]));
});
app.delete('/api/bookings/:id', requireAuth, requirePerm('bookings:update'), async (req, res) => {
  const b = await one('SELECT * FROM bookings WHERE id = $1', [req.params.id]);
  if (!b) return res.status(404).json({ error: 'Booking not found' });
  if (!assertClientAccess(req, b.client_id)) return res.status(403).json({ error: 'Access denied' });
  await q('DELETE FROM bookings WHERE id = $1', [b.id]);
  await audit(req.user.id, b.client_id, 'BOOKING_DELETED', `Booking #${b.id} deleted`, req.ip);
  res.json({ ok: true });
});

// ---------- STAFF / USERS / ROLES ----------
app.get('/api/roles', requireAuth, (req, res) => {
  res.json({ roles: ROLE_CATALOG, permissions: PERMISSION_CATALOG, order_statuses: ORDER_STATUSES });
});
app.get('/api/staff', requireAuth, requireRole('SUPER_ADMIN','VELCOR_STAFF','CLIENT_OWNER'), async (req, res) => {
  let rows;
  if (isClient(req.user)) rows = await q('SELECT * FROM users WHERE client_id = $1 ORDER BY id DESC', [req.user.client_id]);
  else rows = await q('SELECT * FROM users ORDER BY id DESC');
  res.json(rows.map(safeUser));
});
app.get('/api/staff/:id', requireAuth, requireRole('SUPER_ADMIN','VELCOR_STAFF','CLIENT_OWNER'), async (req, res) => {
  const u = await one('SELECT * FROM users WHERE id = $1', [req.params.id]);
  if (!u) return res.status(404).json({ error: 'User not found' });
  if (isClient(req.user) && u.client_id !== req.user.client_id) return res.status(403).json({ error: 'Access denied' });
  res.json(safeUser(u));
});
app.post('/api/staff', requireAuth, requireRole('SUPER_ADMIN','CLIENT_OWNER'), async (req, res) => {
  try {
    let { email, password, name, role, client_id, permissions } = req.body || {};
    if (!validEmail(email) || !password || password.length < 8 || !name) return res.status(400).json({ error: 'Name, valid email and password (min 8) required' });
    if (isClient(req.user)) {
      // client admins can only create accounts inside their own client, client roles only
      client_id = req.user.client_id;
      if (role && !['CLIENT_OWNER', 'CLIENT_STAFF'].includes(role)) return res.status(403).json({ error: 'Client accounts can only be created with client roles' });
      role = role || 'CLIENT_STAFF';
    }
    if (!role) return res.status(400).json({ error: 'Role required' });
    if (!ROLE_CATALOG.find(r => r.role === role)) return res.status(400).json({ error: 'Invalid role' });
    if (role.startsWith('CLIENT') && !client_id) return res.status(400).json({ error: 'client_id required for client roles' });
    const cleanPerms = (Array.isArray(permissions) ? permissions : [])
      .filter(p => PERMISSION_CATALOG.includes(p) || p === '*')
      .filter(p => !(isClient(req.user) && p === '*')); // client admins cannot grant wildcard
    const r = await q('INSERT INTO users (email, password_hash, name, role, client_id, permissions) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
      [email.toLowerCase(), bcrypt.hashSync(password, 10), esc(name), role, client_id ? Number(client_id) : null,
       JSON.stringify(cleanPerms)]);
    await audit(req.user.id, client_id ? Number(client_id) : null, 'STAFF_CREATED', `${name} (${role}) created`, req.ip);
    res.status(201).json(safeUser(r[0]));
  } catch (e) { logErr(e); res.status(400).json({ error: rmsg(e) }); }
});
app.put('/api/staff/:id', requireAuth, requireRole('SUPER_ADMIN','CLIENT_OWNER'), async (req, res) => {
  const u = await one('SELECT * FROM users WHERE id = $1', [req.params.id]);
  if (!u) return res.status(404).json({ error: 'User not found' });
  if (isClient(req.user) && u.client_id !== req.user.client_id) return res.status(403).json({ error: 'Access denied' });
  if (u.id === req.user.id) return res.status(400).json({ error: 'Cannot edit your own account here' });
  const { name, role, permissions, is_active } = req.body || {};
  let nextRole = role || u.role;
  if (isClient(req.user)) {
    // PRIVILEGE ESCALATION GUARD: client admins can never assign platform roles
    if (role && !['CLIENT_OWNER', 'CLIENT_STAFF'].includes(role)) return res.status(403).json({ error: 'Insufficient permissions to assign this role' });
    if (!['CLIENT_OWNER', 'CLIENT_STAFF'].includes(nextRole)) nextRole = u.role;
  } else if (!ROLE_CATALOG.find(r => r.role === nextRole)) {
    return res.status(400).json({ error: 'Invalid role' });
  }
  let nextPerms = permissions !== undefined ? (Array.isArray(permissions) ? permissions : []) : arr(u.permissions, []);
  nextPerms = nextPerms.filter(p => PERMISSION_CATALOG.includes(p) || p === '*');
  if (isClient(req.user)) nextPerms = nextPerms.filter(p => p !== '*'); // no wildcard grants from client admins
  const r = await q('UPDATE users SET name = $1, role = $2, permissions = $3, is_active = $4 WHERE id = $5 RETURNING *',
    [esc(name || u.name), nextRole, JSON.stringify(nextPerms), is_active === undefined ? u.is_active : !!is_active, u.id]);
  await audit(req.user.id, u.client_id, 'STAFF_UPDATED', `${u.name} updated${role && role !== u.role ? ` (role ${u.role} → ${nextRole})` : ''}`, req.ip);
  res.json(safeUser(r[0]));
});
app.delete('/api/staff/:id', requireAuth, requireRole('SUPER_ADMIN','CLIENT_OWNER'), async (req, res) => {
  const u = await one('SELECT * FROM users WHERE id = $1', [req.params.id]);
  if (!u) return res.status(404).json({ error: 'User not found' });
  if (isClient(req.user) && u.client_id !== req.user.client_id) return res.status(403).json({ error: 'Access denied' });
  if (u.id === req.user.id) return res.status(400).json({ error: 'Cannot delete yourself' });
  await q('DELETE FROM users WHERE id = $1', [u.id]);
  await audit(req.user.id, u.client_id, 'STAFF_DELETED', `${u.name} deleted`, req.ip);
  res.json({ ok: true });
});

// ---------- LOGS / SECURITY / NOTIFICATIONS / SETTINGS / SEARCH ----------
app.get('/api/logs', requireAuth, requirePerm('logs:view'), async (req, res) => {
  const cid = scopeClientId(req);
  const where = []; const args = [];
  if (cid) { args.push(cid); where.push(`a.client_id = $${args.length}`); }
  if (req.query.action) { args.push(req.query.action); where.push(`a.action = $${args.length}`); }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const rows = fmtAll(await q(
    `SELECT a.*, u.name AS user_name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
     ${w} ORDER BY a.id DESC LIMIT 200`, args));
  res.json(rows);
});
const SECURITY_ACTIONS = ['LOGIN_FAILED','PASSWORD_RESET_REQUEST','PASSWORD_RESET','PASSWORD_CHANGED','CLIENT_SUSPENDED','CLIENT_DELETED','STAFF_UPDATED','STAFF_DELETED'];
app.get('/api/system/security', requireAuth, requireRole('SUPER_ADMIN','VELCOR_STAFF'), async (req, res) => {
  const rows = fmtAll(await q(
    `SELECT a.*, u.name AS user_name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.action = ANY($1::text[]) ORDER BY a.id DESC LIMIT 200`, [SECURITY_ACTIONS]));
  res.json(rows);
});
app.get('/api/system/errors', requireAuth, requireRole('SUPER_ADMIN','VELCOR_STAFF'), async (req, res) => {
  const rows = fmtAll(await q('SELECT * FROM error_logs ORDER BY id DESC LIMIT 200'));
  res.json(rows);
});
app.get('/api/system/metrics', requireAuth, requireRole('SUPER_ADMIN','VELCOR_STAFF'), async (req, res) => {
  const byRoute = await q(
    `SELECT method, path, COUNT(*)::int AS calls, ROUND(AVG(duration_ms))::int AS avg_ms, MAX(duration_ms) AS max_ms
     FROM api_metrics WHERE created_at >= now() - interval '24 hours'
     GROUP BY method, path ORDER BY calls DESC LIMIT 30`);
  const totals = await one(
    `SELECT COUNT(*)::int AS calls, ROUND(AVG(duration_ms))::int AS avg_ms,
            COUNT(*) FILTER (WHERE status >= 500)::int AS errors5xx,
            COUNT(*) FILTER (WHERE status >= 400)::int AS errors4xx
     FROM api_metrics WHERE created_at >= now() - interval '24 hours'`);
  res.json({ byRoute, totals });
});
app.get('/api/system/health', requireAuth, requireRole('SUPER_ADMIN','VELCOR_STAFF'), async (req, res) => {
  try {
    const tables = ['clients','users','websites','orders','order_items','order_events','products','categories','customers','payments','bookings','subscriptions','audit_logs','notifications','settings','error_logs','api_metrics'];
    const counts = {};
    for (const t of tables) counts[t] = (await one(`SELECT COUNT(*)::int AS c FROM ${t}`)).c;
    const migrations = await migrationStatus();
    res.json({
      db: 'ok', engine: 'PostgreSQL (PGlite)', path: DB_PATH,
      uptime_seconds: Math.round((Date.now() - STARTED) / 1000),
      migrations, counts,
      maintenance_mode: await getSetting('maintenance_mode', 'off'),
      payment_gateway: await getSetting('payment_gateway', 'disabled'),
    });
  } catch (e) { res.status(500).json({ db: 'error', error: e.message }); }
});
// Online database backup (PGlite consistent data-directory snapshot) + listing
const BACKUP_DIR = path.join(__dirname, 'backups');
app.post('/api/system/backup', requireAuth, requireRole('SUPER_ADMIN'), async (req, res) => {
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const buf = await backupDataDir();
    const name = `velcor-${new Date().toISOString().replace(/[:.]/g, '-')}.tar.gz`;
    fs.writeFileSync(path.join(BACKUP_DIR, name), buf);
    await audit(req.user.id, null, 'DB_BACKUP', `Backup created (${(buf.length / 1024 / 1024).toFixed(1)} MB)`, req.ip);
    res.status(201).json({ ok: true, name, size: buf.length });
  } catch (e) { logErr(e); res.status(500).json({ error: emsg(e) }); }
});
app.get('/api/system/backups', requireAuth, requireRole('SUPER_ADMIN'), async (req, res) => {
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const files = fs.readdirSync(BACKUP_DIR).filter(f => f.endsWith('.tar.gz')).map(f => {
      const st = fs.statSync(path.join(BACKUP_DIR, f));
      return { name: f, size: st.size, created_at: fmt({ d: st.mtime }).d };
    }).sort((a, b) => b.name.localeCompare(a.name));
    res.json(files);
  } catch (e) { res.status(500).json({ error: emsg(e) }); }
});

app.get('/api/notifications', requireAuth, async (req, res) => {
  const rows = fmtAll(await q('SELECT * FROM notifications WHERE user_id = $1 ORDER BY id DESC LIMIT 30', [req.user.id]));
  res.json(rows);
});
app.post('/api/notifications/:id/read', requireAuth, async (req, res) => {
  await q('UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
  res.json({ ok: true });
});
app.post('/api/notifications/read-all', requireAuth, async (req, res) => {
  await q('UPDATE notifications SET is_read = TRUE WHERE user_id = $1', [req.user.id]);
  res.json({ ok: true });
});
app.get('/api/settings', requireAuth, async (req, res) => {
  const keys = ['system_name','support_email','maintenance_mode','session_hours','payment_gateway'];
  const out = {};
  for (const k of keys) out[k] = await getSetting(k, '');
  res.json(out);
});
app.put('/api/settings', requireAuth, requireRole('SUPER_ADMIN'), async (req, res) => {
  const { system_name, support_email, maintenance_mode, session_hours, payment_gateway } = req.body || {};
  if (system_name !== undefined) await setSetting('system_name', system_name);
  if (support_email !== undefined) await setSetting('support_email', support_email);
  if (maintenance_mode !== undefined) await setSetting('maintenance_mode', maintenance_mode);
  if (session_hours !== undefined) await setSetting('session_hours', session_hours);
  if (payment_gateway !== undefined) await setSetting('payment_gateway', payment_gateway);
  if (maintenance_mode !== undefined) maintCache = { value: maintenance_mode, at: Date.now() }; // apply immediately
  if (session_hours !== undefined) { const h = Number(session_hours); if (!Number.isFinite(h) || h < 1 || h > 72) return res.status(400).json({ error: 'Session hours must be between 1 and 72' }); }
  if (support_email !== undefined && support_email && !validEmail(support_email)) return res.status(400).json({ error: 'Valid support email required' });
  await audit(req.user.id, null, 'SETTINGS_UPDATED', 'System settings updated', req.ip);
  res.json({ ok: true });
});
app.get('/api/search', requireAuth, async (req, res) => {
  const q1 = (req.query.q || '').toLowerCase();
  if (!q1) return res.json({ clients: [], websites: [], orders: [], products: [], customers: [] });
  const cid = scopeClientId(req);
  const like = `%${q1}%`;
  const clients = isMaster(req.user)
    ? fmtAll(await q('SELECT * FROM clients WHERE LOWER(name) LIKE $1 OR LOWER(domain) LIKE $1 ORDER BY id DESC LIMIT 5', [like]))
    : [];
  const websites = fmtAll(await q(
    `SELECT * FROM websites WHERE (LOWER(name) LIKE $1 OR LOWER(domain) LIKE $1) ${cid ? 'AND client_id = $2' : ''} ORDER BY id DESC LIMIT 5`,
    cid ? [like, cid] : [like]));
  const orders = fmtAll(await q(
    `SELECT * FROM orders WHERE (LOWER(ref) LIKE $1 OR LOWER(customer_name) LIKE $1) ${cid ? 'AND client_id = $2' : ''} ORDER BY id DESC LIMIT 5`,
    cid ? [like, cid] : [like]));
  const products = fmtAll(await q(
    `SELECT * FROM products WHERE LOWER(name) LIKE $1 ${cid ? 'AND client_id = $2' : ''} ORDER BY id DESC LIMIT 5`,
    cid ? [like, cid] : [like]));
  const customers = fmtAll(await q(
    `SELECT * FROM customers WHERE (LOWER(name) LIKE $1 OR LOWER(email) LIKE $1) ${cid ? 'AND client_id = $2' : ''} ORDER BY id DESC LIMIT 5`,
    cid ? [like, cid] : [like]));
  res.json({ clients, websites, orders, products, customers });
});

// ---------- ANALYTICS (real aggregates, date filtering, CSV export) ----------
const validDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
function dateRange(req) {
  const from = req.query.from || null;
  const to = req.query.to || null;
  if ((from && !validDate(from)) || (to && !validDate(to))) return { bad: true, where: [], args: [], w: '' };
  const where = []; const args = [];
  if (from) { args.push(from); where.push(`o.created_at >= $${args.length}::date`); }
  if (to) { args.push(to); where.push(`o.created_at < ($${args.length}::date + interval '1 day')`); }
  return { where, args, w: where.length ? ' AND ' + where.join(' AND ') : '' };
}
app.get('/api/analytics/sales', requireAuth, requirePerm('reports:view'), async (req, res) => {
  const cid = scopeClientId(req);
  const dr = dateRange(req); if (dr.bad) return res.status(400).json({ error: 'Invalid date — expected YYYY-MM-DD' });
  const { where, args, w } = dr;
  const cond = [...where]; const par = [...args];
  if (cid) { par.push(cid); cond.push(`o.client_id = $${par.length}`); }
  const wc = cond.length ? 'WHERE ' + cond.join(' AND ') : '';
  const rows = await q(
    `SELECT to_char(o.created_at, 'YYYY-MM-DD') AS date,
            COALESCE(SUM(o.total) FILTER (WHERE o.status <> 'Cancelled'),0)::int AS revenue,
            COUNT(*)::int AS orders,
            COUNT(*) FILTER (WHERE o.status = 'Completed')::int AS completed
     FROM orders o ${wc} GROUP BY 1 ORDER BY 1`, par);
  const totals = await one(
    `SELECT COALESCE(SUM(o.total),0)::int AS revenue, COUNT(*)::int AS orders,
            COALESCE(AVG(o.total),0)::int AS avg_order
     FROM orders o ${wc}`, par);
  res.json({ rows, totals });
});
app.get('/api/analytics/orders', requireAuth, requirePerm('reports:view'), async (req, res) => {
  const cid = scopeClientId(req);
  const dr = dateRange(req); if (dr.bad) return res.status(400).json({ error: 'Invalid date — expected YYYY-MM-DD' });
  const { where, args } = dr;
  const cond = [...where]; const par = [...args];
  if (cid) { par.push(cid); cond.push(`o.client_id = $${par.length}`); }
  const wc = cond.length ? 'WHERE ' + cond.join(' AND ') : '';
  const byStatus = await q(`SELECT o.status, COUNT(*)::int AS count FROM orders o ${wc} GROUP BY o.status ORDER BY 2 DESC`, par);
  const byFulfillment = await q(`SELECT o.fulfillment, COUNT(*)::int AS count FROM orders o ${wc} GROUP BY o.fulfillment`, par);
  res.json({ byStatus, byFulfillment });
});
app.get('/api/analytics/customers', requireAuth, requirePerm('reports:view'), async (req, res) => {
  const cid = scopeClientId(req);
  const par = cid ? [cid] : [];
  const rows = await q(
    `SELECT cu.name, cu.email, cu.orders_count, cu.total_spent,
            COUNT(o.id)::int AS real_orders, COALESCE(SUM(o.total) FILTER (WHERE o.status <> 'Cancelled'),0)::int AS lifetime
     FROM customers cu LEFT JOIN orders o ON o.customer_id = cu.id
     ${cid ? 'WHERE cu.client_id = $1' : ''}
     GROUP BY cu.id ORDER BY lifetime DESC, cu.total_spent DESC LIMIT 20`, par);
  res.json(rows);
});
app.get('/api/analytics/products', requireAuth, requirePerm('reports:view'), async (req, res) => {
  const cid = scopeClientId(req);
  const par = cid ? [cid] : [];
  const rows = await q(
    `SELECT p.name, p.sku, p.stock, p.price, p.available,
            COALESCE(SUM(oi.qty),0)::int AS sold, COALESCE(SUM(oi.qty * oi.price),0)::int AS revenue
     FROM products p LEFT JOIN order_items oi ON oi.product_id = p.id
     ${cid ? 'WHERE p.client_id = $1' : ''}
     GROUP BY p.id ORDER BY revenue DESC, sold DESC LIMIT 30`, par);
  res.json(rows);
});
app.get('/api/analytics/export', requireAuth, requirePerm('reports:view'), async (req, res) => {
  const report = req.query.report || 'sales';
  let rows; let header;
  if (report === 'orders') {
    const cid = scopeClientId(req);
    const dr = dateRange(req); if (dr.bad) return res.status(400).json({ error: 'Invalid date — expected YYYY-MM-DD' });
    const { where, args } = dr;
    const cond = [...where]; const par = [...args];
    if (cid) { par.push(cid); cond.push(`o.client_id = $${par.length}`); }
    const wc = cond.length ? 'WHERE ' + cond.join(' AND ') : '';
    rows = await q(`SELECT o.ref, o.customer_name, o.total, o.status, o.fulfillment, to_char(o.created_at,'YYYY-MM-DD') AS date
                    FROM orders o ${wc} ORDER BY o.id DESC LIMIT 5000`, par);
    header = ['ref','customer_name','total','status','fulfillment','date'];
  } else if (report === 'products') {
    rows = await q(`SELECT name, sku, price, stock, status FROM products ${scopeClientId(req) ? 'WHERE client_id = $1' : ''} ORDER BY id LIMIT 5000`,
      scopeClientId(req) ? [scopeClientId(req)] : []);
    header = ['name','sku','price','stock','status'];
  } else if (report === 'customers') {
    rows = await q(`SELECT name, email, phone, orders_count, total_spent FROM customers ${scopeClientId(req) ? 'WHERE client_id = $1' : ''} ORDER BY id LIMIT 5000`,
      scopeClientId(req) ? [scopeClientId(req)] : []);
    header = ['name','email','phone','orders_count','total_spent'];
  } else {
    const cid = scopeClientId(req);
    const dr = dateRange(req); if (dr.bad) return res.status(400).json({ error: 'Invalid date — expected YYYY-MM-DD' });
    const { where, args } = dr;
    const cond = [...where]; const par = [...args];
    if (cid) { par.push(cid); cond.push(`o.client_id = $${par.length}`); }
    const wc = cond.length ? 'WHERE ' + cond.join(' AND ') : '';
    rows = await q(`SELECT to_char(o.created_at,'YYYY-MM-DD') AS date,
                           COALESCE(SUM(o.total) FILTER (WHERE o.status <> 'Cancelled'),0)::int AS revenue,
                           COUNT(*)::int AS orders
                    FROM orders o ${wc} GROUP BY 1 ORDER BY 1`, par);
    header = ['date','revenue','orders'];
  }
  const escCsv = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const csv = [header.join(',')].concat(rows.map(r => header.map(h => escCsv(r[h])).join(','))).join('\n');
  await audit(req.user.id, scopeClientId(req), 'ANALYTICS_EXPORT', `${report} report exported (${rows.length} rows)`, req.ip);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="velcor-${report}-${new Date().toISOString().slice(0,10)}.csv"`);
  res.send(csv);
});

// ---------- misc ----------
app.get('/api/health', async (req, res) => {
  try {
    await one('SELECT 1 AS ok');
    res.json({ ok: true, db: 'ok', service: 'VELCOR Admin API', time: new Date().toISOString(), uptime_seconds: Math.round((Date.now() - STARTED) / 1000) });
  } catch (e) { res.status(503).json({ ok: false, db: 'error', error: emsg(e) }); }
});

// ---------- error handling ----------
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error(err);
  try {
    q('INSERT INTO error_logs (message, stack, path, method, user_id) VALUES ($1,$2,$3,$4,$5)',
      [String(err.message || err), String(err.stack || '').slice(0, 4000), req.originalUrl || req.path, req.method, req.user?.id || null]).catch(() => {});
  } catch {}
  res.status(500).json({ error: 'Internal server error' });
});

// ---------- bootstrap ----------
const applied = await migrate();
await cleanupMetrics();
setInterval(() => cleanupMetrics(), 24 * 60 * 60 * 1000).unref();

// Demo data is a development-only convenience. Production starts empty (or with
// SEED_DEMO=1 explicitly) and provisions a super admin on first boot.
let seedResult = { seeded: false };
if (!isProd || process.env.SEED_DEMO === '1') {
  seedResult = await seed();
} else {
  const users = await one('SELECT COUNT(*)::int AS c FROM users');
  if (users.c === 0) {
    const email = (process.env.ADMIN_EMAIL || 'admin@velcor.com').toLowerCase();
    const pw = process.env.ADMIN_PASSWORD || crypto.randomBytes(15).toString('base64url');
    await q('INSERT INTO users (email, password_hash, name, role, permissions) VALUES ($1,$2,$3,\'SUPER_ADMIN\',\'["*"]\')',
      [email, bcrypt.hashSync(pw, 10), 'VELCOR Administrator']);
    console.log('------------------------------------------------------------');
    console.log(`SUPER_ADMIN created: ${email}`);
    console.log(`Password: ${pw}`);
    console.log('Record it now — this password is shown only once.');
    console.log('------------------------------------------------------------');
  }
}

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`VELCOR API (PostgreSQL) listening on :${PORT} [${isProd ? 'production' : 'development'}]`);
  if (applied.length) console.log(`Migrations applied: ${applied.join(', ')}`);
  if (seedResult.seeded) console.log('Development seed data loaded (12 demo clients).');
});

// Graceful shutdown: finish in-flight requests, close the database cleanly.
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    console.log(`\n${sig} received — shutting down gracefully…`);
    server.close(async () => {
      try { await db.close(); } catch {}
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
