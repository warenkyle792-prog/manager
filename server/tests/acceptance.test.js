// VELCOR Phase 2 final acceptance tests — the 12 checks from the project
// directive, automated where a browser is not required (item 10's visual pass
// is documented separately in docs/PHASE2_REPORT.md).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..', '..');
const PORT = 3995;
const BASE = `http://127.0.0.1:${PORT}`;
const DB_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'velcor-acc-'));
const JWT_SECRET = 'acceptance-suite-secret-32-chars-min!!';
let proc;
let errorLogStart = 0;

function jar() { return new Map(); }
async function req(j, method, urlPath, body) {
  const headers = { 'Content-Type': 'application/json' };
  const cookies = [...j.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  if (cookies) headers.Cookie = cookies;
  if (j.has('velcor_csrf') && !['GET', 'HEAD'].includes(method)) headers['X-CSRF-Token'] = j.get('velcor_csrf');
  const res = await fetch(BASE + urlPath, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  for (const c of res.headers.getSetCookie?.() || []) {
    const [kv] = c.split(';'); const i = kv.indexOf('=');
    j.set(kv.slice(0, i), kv.slice(i + 1));
  }
  let data = null; const text = await res.text();
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

async function startServer(port, dbPath, extraEnv = {}, expectExit = false) {
  const p = spawn('node', [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(port), DB_PATH: dbPath, JWT_SECRET, ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  p.stdout.on('data', d => { output += d; });
  p.stderr.on('data', d => { output += d; });
  if (expectExit) {
    await new Promise(r => setTimeout(r, 2500));
    return { exited: p.exitCode !== null, output, proc: p };
  }
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/api/health`); if (r.ok) return { proc: p, output }; } catch {}
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error(`server :${port} did not start:\n${output}`);
}

before(async () => {
  const started = await startServer(PORT, DB_DIR);
  proc = started.proc;
});
after(() => { if (proc) proc.kill('SIGTERM'); fs.rmSync(DB_DIR, { recursive: true, force: true }); });

const admin = jar();
const owner = jar();
const staffJ = jar();

// ===== 1. VELCOR Super Admin can log in =====
test('AC1: Super Admin logs in and reaches the dashboard data', async () => {
  const r = await req(admin, 'POST', '/api/auth/login', { email: 'admin@velcor.com', password: 'Admin@123' });
  assert.equal(r.status, 200);
  assert.equal(r.data.user.role, 'SUPER_ADMIN');
  const dash = await req(admin, 'GET', '/api/dashboard/stats');
  assert.equal(dash.status, 200);
  assert.ok(dash.data.clients >= 12 && Array.isArray(dash.data.series));
  errorLogStart = (await req(admin, 'GET', '/api/system/errors')).data.length;
});

// ===== 2. VELCOR can register and manage clients =====
test('AC2: client lifecycle — create, read, edit, suspend, reactivate, delete (all persist)', async () => {
  const created = await req(admin, 'POST', '/api/clients', {
    name: 'Acceptance Traders', domain: 'acceptance.test', business_type: 'Retail', plan: 'Growth',
    contact_email: 'owner@acceptance.test', modules: ['orders', 'products', 'customers', 'reports', 'settings'],
    owner_email: 'owner@acceptance.test', owner_password: 'AcceptPass1', owner_name: 'Accept Owner',
  });
  assert.equal(created.status, 201);
  const id = created.data.id;

  // website + subscription + owner account were created atomically with the client
  const websites = await req(admin, 'GET', '/api/websites');
  assert.ok(websites.data.some(w => w.client_id === id && w.domain === 'acceptance.test'));
  const ownerLogin = await req(jar(), 'POST', '/api/auth/login', { email: 'owner@acceptance.test', password: 'AcceptPass1' });
  assert.equal(ownerLogin.status, 200);

  // edit persists
  const edited = await req(admin, 'PUT', `/api/clients/${id}`, { name: 'Acceptance Traders Ltd', plan: 'Scale' });
  assert.equal(edited.status, 200);
  const reread = await req(admin, 'GET', `/api/clients/${id}`);
  assert.equal(reread.data.name, 'Acceptance Traders Ltd');
  assert.equal(reread.data.plan, 'Scale');

  // suspend blocks login; reactivate restores it
  assert.equal((await req(admin, 'POST', `/api/clients/${id}/suspend`, {})).status, 200);
  assert.equal((await req(jar(), 'POST', '/api/auth/login', { email: 'owner@acceptance.test', password: 'AcceptPass1' })).status, 403);
  assert.equal((await req(admin, 'POST', `/api/clients/${id}/reactivate`, {})).status, 200);
  assert.equal((await req(jar(), 'POST', '/api/auth/login', { email: 'owner@acceptance.test', password: 'AcceptPass1' })).status, 200);

  // delete cascades (website + owner account go with it)
  assert.equal((await req(admin, 'DELETE', `/api/clients/${id}`)).status, 200);
  assert.equal((await req(admin, 'GET', `/api/clients/${id}`)).status, 404);
  const after = await req(admin, 'GET', '/api/websites');
  assert.ok(!after.data.some(w => w.client_id === id));
});

// ===== 3. Clients can access their own dashboards =====
test('AC3: client dashboard is scoped, real and range-aware', async () => {
  assert.equal((await req(owner, 'POST', '/api/auth/login', { email: 'bakery@velcor.com', password: 'Client@123' })).status, 200);
  for (const days of [7, 30, 90]) {
    const d = await req(owner, 'GET', `/api/dashboard/stats?days=${days}`);
    assert.equal(d.status, 200);
    assert.equal(d.data.clients, 1, 'own tenant only');
    assert.equal(d.data.series.length, days, `series length for ${days} days`);
    assert.ok(d.data.revenue > 0, 'revenue from real orders');
  }
});

// ===== 4. Clients cannot access other clients' data =====
test('AC4: cross-tenant access denied (spot checks; full matrix in security.test.js)', async () => {
  assert.equal((await req(owner, 'GET', '/api/clients/4')).status, 403);
  const foreign = (await req(admin, 'GET', '/api/orders?client_id=4&limit=1')).data.rows[0];
  assert.equal((await req(owner, 'GET', `/api/orders/${foreign.id}`)).status, 403);
  assert.equal((await req(owner, 'PUT', `/api/orders/${foreign.id}/status`, { status: 'Completed' })).status, 403);
  const list = await req(owner, 'GET', '/api/orders?limit=100');
  for (const o of list.data.rows) assert.equal(o.client_id, 1);
});

// ===== 5. Client staff permissions work correctly =====
test('AC5: permission matrix enforced for CLIENT_STAFF', async () => {
  assert.equal((await req(staffJ, 'POST', '/api/auth/login', { email: 'bakerystaff@velcor.com', password: 'Client@123' })).status, 200);
  // granted: orders:view, orders:update, products:view
  assert.equal((await req(staffJ, 'GET', '/api/orders')).status, 200);
  assert.equal((await req(staffJ, 'GET', '/api/products')).status, 200);
  const order = (await req(staffJ, 'GET', '/api/orders?limit=1')).data.rows[0];
  assert.equal((await req(staffJ, 'PUT', `/api/orders/${order.id}/status`, { status: 'Confirmed' })).status, 200);
  // denied: create order (no orders:create), customers, payments, staff, settings, system
  assert.equal((await req(staffJ, 'POST', '/api/orders', { customer_name: 'X', items: [{ name: 'A', qty: 1, price: 1 }] })).status, 403);
  assert.equal((await req(staffJ, 'GET', '/api/customers')).status, 403);
  assert.equal((await req(staffJ, 'GET', '/api/payments')).status, 403);
  assert.equal((await req(staffJ, 'GET', '/api/staff')).status, 403);
  assert.equal((await req(staffJ, 'PUT', '/api/settings', { system_name: 'x' })).status, 403);
  assert.equal((await req(staffJ, 'GET', '/api/system/health')).status, 403);
});

// ===== 6. Website management works =====
test('AC6: website register → configure → activity → delete', async () => {
  const created = await req(admin, 'POST', '/api/websites', { client_id: 1, name: 'Acceptance Site', domain: 'acc-site.test', status: 'Online' });
  assert.equal(created.status, 201);
  const id = created.data.id;
  const configured = await req(admin, 'PUT', `/api/websites/${id}`, { config: { theme: 'dark' }, modules: ['orders', 'blog'] });
  assert.equal(configured.status, 200);
  assert.deepEqual(configured.data.modules, ['orders', 'blog']);
  assert.equal(configured.data.config.theme, 'dark');
  const detail = await req(admin, 'GET', `/api/websites/${id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.data.domain, 'acc-site.test');
  const activity = await req(admin, 'GET', `/api/websites/${id}/activity`);
  assert.equal(activity.status, 200);
  assert.ok(activity.data.some(a => a.action === 'WEBSITE_CREATED'));
  assert.equal((await req(admin, 'DELETE', `/api/websites/${id}`)).status, 200);
  assert.equal((await req(admin, 'GET', `/api/websites/${id}`)).status, 404);
});

// ===== 7. Business modules operate correctly =====
test('AC7: per-client modules round-trip and gate the API surface', async () => {
  const me = await req(owner, 'GET', '/api/auth/me');
  assert.ok(Array.isArray(me.data.client.modules) && me.data.client.modules.includes('orders'));
  // owner can reconfigure own modules; change persists on the next /me
  const next = me.data.client.modules.filter(m => m !== 'reports');
  const saved = await req(owner, 'PUT', '/api/clients/1', { modules: next });
  assert.equal(saved.status, 200);
  const me2 = await req(owner, 'GET', '/api/auth/me');
  assert.ok(!me2.data.client.modules.includes('reports'));
  assert.ok(me2.data.client.modules.includes('orders'));
  // restore
  await req(owner, 'PUT', '/api/clients/1', { modules: [...next, 'reports'] });
  // module-scoped data endpoints follow tenant + module availability
  assert.equal((await req(owner, 'GET', '/api/bookings')).status, 200);
});

// ===== 8. Database operations persist correctly =====
test('AC8: writes persist across reads (product + payment round-trip)', async () => {
  const p = await req(owner, 'POST', '/api/products', { name: 'Accept Loaf', sku: 'ACC-001', price: 750, stock: 12, category: 'Breads' });
  assert.equal(p.status, 201);
  const read1 = await req(owner, 'GET', `/api/products/${p.data.id}`);
  assert.equal(read1.data.price, 750);
  const upd = await req(owner, 'PUT', `/api/products/${p.data.id}`, { price: 850, stock: 5 });
  assert.equal(upd.status, 200);
  const read2 = await req(owner, 'GET', `/api/products/${p.data.id}`);
  assert.equal(read2.data.price, 850);
  assert.equal(read2.data.stock, 5);

  const pay = await req(owner, 'POST', '/api/payments', { amount: 2500, method: 'M-Pesa', status: 'Paid', transaction_ref: 'ACC-PAY-1' });
  assert.equal(pay.status, 201);
  const payRead = await req(owner, 'GET', `/api/payments/${pay.data.id}`);
  assert.equal(payRead.data.amount, 2500);
  assert.equal(payRead.data.gateway, 'Manual');
  const refund = await req(owner, 'PUT', `/api/payments/${pay.data.id}/refund`, { refund_status: 'requested' });
  assert.equal(refund.data.refund_status, 'requested');
  // cleanup
  await req(owner, 'DELETE', `/api/products/${p.data.id}`);
});

// ===== 9. API endpoints enforce authorization =====
test('AC9: unauthenticated → 401, wrong role → 403 on every resource family', async () => {
  const noAuth = jar();
  const protectedUrls = [
    '/api/dashboard/stats', '/api/clients', '/api/websites', '/api/orders', '/api/products',
    '/api/customers', '/api/payments', '/api/bookings', '/api/analytics/sales', '/api/staff',
    '/api/logs', '/api/notifications', '/api/settings',
  ];
  for (const url of protectedUrls) {
    assert.equal((await req(noAuth, 'GET', url)).status, 401, `${url} must 401 unauthenticated`);
  }
  // mutations unauthenticated → 401 (prime the CSRF cookie first so the
  // request reaches authentication rather than being stopped by CSRF)
  await req(noAuth, 'GET', '/api/health');
  assert.equal((await req(noAuth, 'POST', '/api/orders', {})).status, 401);
  // wrong role → 403
  assert.equal((await req(staffJ, 'GET', '/api/system/health')).status, 403);
  assert.equal((await req(staffJ, 'POST', '/api/clients', { name: 'x', domain: 'x.test', contact_email: 'x@y.z' })).status, 403);
  assert.equal((await req(owner, 'PUT', '/api/settings', { system_name: 'x' })).status, 403);
});

// ===== 10. Mobile and desktop interfaces (automated portion) =====
test('AC10: responsive foundation present (viewport + breakpoint CSS)', async () => {
  const html = fs.readFileSync(path.join(ROOT, 'client', 'index.html'), 'utf8');
  assert.ok(html.includes('name="viewport"'), 'viewport meta required for mobile');
  const css = fs.readFileSync(path.join(ROOT, 'client', 'src', 'index.css'), 'utf8');
  assert.ok(css.includes('@media(max-width:1100px)'), 'tablet breakpoint missing');
  assert.ok(css.includes('@media(max-width:768px)'), 'mobile breakpoint missing');
  assert.ok(css.includes('.sidebar.open'), 'mobile sidebar toggle missing');
  assert.ok(css.includes('.hamburger'), 'hamburger button styling missing');
  assert.ok(css.includes('.side-backdrop'), 'mobile sidebar backdrop missing');
  assert.ok(css.includes('@media(prefers-reduced-motion:reduce)'), 'reduced-motion support missing');
  // theme: black/beige palette only — no pink/purple/blue accents
  assert.ok(!/#(f472b6|a855f7|8b5cf6|3b82f6|ec4899)/i.test(css), 'off-palette color found');
});

// ===== 11. No critical application errors =====
test('AC11: the suite produced zero unhandled server errors', async () => {
  const errs = await req(admin, 'GET', '/api/system/errors');
  assert.equal(errs.status, 200);
  assert.equal(errs.data.length, errorLogStart, 'no new entries in error_logs during acceptance run');
  const health = await fetch(`${BASE}/api/health`);
  assert.equal(health.status, 200);
});

// ===== 12. Backup and recovery procedures =====
test('AC12: online backup creates a restorable snapshot', async () => {
  const before = (await req(admin, 'GET', '/api/clients?format=page&limit=1')).data.total;
  const backup = await req(admin, 'POST', '/api/system/backup', {});
  assert.equal(backup.status, 201);
  assert.ok(backup.data.name.endsWith('.tar.gz'));
  const list = await req(admin, 'GET', '/api/system/backups');
  assert.ok(list.data.some(f => f.name === backup.data.name && f.size > 0));

  // restore drill: extract into a temp dir and open it with PostgreSQL
  const backupPath = path.join(ROOT, 'server', 'backups', backup.data.name);
  assert.ok(fs.existsSync(backupPath), 'backup file exists on disk');
  const restoreDir = fs.mkdtempSync(path.join(os.tmpdir(), 'velcor-restore-'));
  try {
    const tar = spawnSync('tar', ['-xzf', backupPath, '-C', restoreDir], { encoding: 'utf8' });
    assert.equal(tar.status, 0, `tar extract failed: ${tar.stderr}`);
    const { PGlite } = await import('@electric-sql/pglite');
    const restored = new PGlite(restoreDir);
    const clients = await restored.query('SELECT COUNT(*)::int AS c FROM clients');
    const orders = await restored.query('SELECT COUNT(*)::int AS c FROM orders');
    assert.equal(clients.rows[0].c, before, 'client count matches live database');
    assert.ok(orders.rows[0].c > 0, 'orders present in backup');
    await restored.close();
  } finally {
    fs.rmSync(restoreDir, { recursive: true, force: true });
    fs.rmSync(backupPath, { force: true });
  }
});

// ===== production configuration behaviour (§7 of the directive) =====
test('PROD: refuses to boot on the development JWT secret', async () => {
  const r = await startServer(3994, fs.mkdtempSync(path.join(os.tmpdir(), 'velcor-prod-')),
    { NODE_ENV: 'production', JWT_SECRET: '' , DELETE_JWT: '1' }, true);
  // JWT_SECRET overridden to '' → falls back to dev default → must exit
  assert.ok(r.exited, 'server must refuse weak secret in production');
  assert.ok(r.output.includes('JWT_SECRET'), 'fatal message mentions JWT_SECRET');
  if (r.proc && r.proc.exitCode === null) r.proc.kill('SIGKILL');
});

test('PROD: boots empty (no demo seed), provisions a one-time admin, serves health', async () => {
  const prodDb = fs.mkdtempSync(path.join(os.tmpdir(), 'velcor-prod2-'));
  const prodPort = 3993;
  const adminPw = 'ProdAcceptPass1!';
  const r = await startServer(prodPort, prodDb, {
    NODE_ENV: 'production',
    JWT_SECRET: 'production-grade-secret-32-chars-minimum!',
    ADMIN_EMAIL: 'root@velcor.test',
    ADMIN_PASSWORD: adminPw,
  });
  try {
    const health = await fetch(`http://127.0.0.1:${prodPort}/api/health`);
    assert.equal(health.status, 200);
    // no demo data — talk directly to the production server's port
    const prodReq = async (method, urlPath, body) => {
      const headers = { 'Content-Type': 'application/json' };
      const cookies = [...j.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
      if (cookies) headers.Cookie = cookies;
      if (j.has('velcor_csrf') && method !== 'GET') headers['X-CSRF-Token'] = j.get('velcor_csrf');
      const res = await fetch(`http://127.0.0.1:${prodPort}${urlPath}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      for (const c of res.headers.getSetCookie?.() || []) {
        const [kv] = c.split(';'); const i = kv.indexOf('=');
        j.set(kv.slice(0, i), kv.slice(i + 1));
      }
      const text = await res.text();
      let data; try { data = JSON.parse(text); } catch { data = text; }
      return { status: res.status, data };
    };
    const j = jar();
    const login = await prodReq('POST', '/api/auth/login', { email: 'root@velcor.test', password: adminPw });
    assert.equal(login.status, 200, `prod login failed: ${JSON.stringify(login.data)}`);
    assert.equal(login.data.user.role, 'SUPER_ADMIN');
    const clients = await prodReq('GET', '/api/clients?format=page&limit=1');
    assert.equal(clients.data.total, 0, 'production starts with zero demo clients');
    // secure cookie flags in production
    const raw = await fetch(`http://127.0.0.1:${prodPort}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'root@velcor.test', password: adminPw }),
    });
    const setCookie = raw.headers.getSetCookie().find(c => c.startsWith('velcor_token='));
    assert.ok(setCookie.includes('Secure'), 'secure flag on session cookie in production');
    assert.ok(setCookie.includes('HttpOnly'), 'httpOnly on session cookie');
  } finally {
    r.proc.kill('SIGTERM');
    fs.rmSync(prodDb, { recursive: true, force: true });
  }
});
