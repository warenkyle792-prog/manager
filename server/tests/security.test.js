// VELCOR security suite — adversarial tests: IDOR/tenant isolation matrix,
// privilege escalation, mass assignment, SQL injection, CSRF, JWT tampering,
// session revocation, upload abuse, maintenance mode.
// Spawns its own server on a fresh database.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3997;
const BASE = `http://127.0.0.1:${PORT}`;
const DB_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'velcor-sec-'));
const JWT_SECRET = 'security-suite-secret-32-chars-minimum!';
let proc;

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
  return { status: res.status, data, res };
}

before(async () => {
  proc = spawn('node', [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), DB_PATH: DB_DIR, JWT_SECRET },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  proc.stdout.on('data', d => { output += d; });
  proc.stderr.on('data', d => { output += d; });
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`${BASE}/api/health`); if (r.ok) return; } catch {}
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('server did not start:\n' + output);
});
after(() => { if (proc) proc.kill('SIGTERM'); fs.rmSync(DB_DIR, { recursive: true, force: true }); });

const admin = jar();       // SUPER_ADMIN
const owner = jar();       // CLIENT_OWNER  (client 1 — Velcor Bakery)
const staff = jar();       // CLIENT_STAFF  (client 1, limited perms)
const OTHER_CLIENT = 4;    // Velcor Shop — must stay unreachable for client 1
let otherOrderId;          // an order belonging to client 4
let otherProductId;
let otherCustomerId;
let otherWebsiteId;
let otherBookingId;
let otherPaymentId;
let otherUserId;           // a user belonging to another client

test('setup: logins + discover cross-tenant ids as admin', async () => {
  assert.equal((await req(admin, 'POST', '/api/auth/login', { email: 'admin@velcor.com', password: 'Admin@123' })).status, 200);
  assert.equal((await req(owner, 'POST', '/api/auth/login', { email: 'bakery@velcor.com', password: 'Client@123' })).status, 200);
  assert.equal((await req(staff, 'POST', '/api/auth/login', { email: 'bakerystaff@velcor.com', password: 'Client@123' })).status, 200);

  const orders = await req(admin, 'GET', `/api/orders?client_id=${OTHER_CLIENT}&limit=1`);
  otherOrderId = orders.data.rows[0].id;
  const prods = await req(admin, 'GET', `/api/products?client_id=${OTHER_CLIENT}`);
  otherProductId = prods.data[0].id;
  const custs = await req(admin, 'GET', `/api/customers?client_id=${OTHER_CLIENT}`);
  otherCustomerId = custs.data[0].id;
  const webs = await req(admin, 'GET', `/api/websites?client_id=${OTHER_CLIENT}`);
  otherWebsiteId = webs.data[0].id;
  let books = await req(admin, 'GET', `/api/bookings?client_id=${OTHER_CLIENT}`);
  if (!books.data.length) {
    const nb = await req(admin, 'POST', '/api/bookings', { client_id: OTHER_CLIENT, customer_name: 'Foreign Guest', service: 'Consultation', scheduled_at: new Date(Date.now() + 86400000).toISOString() });
    books = { data: [nb.data] };
  }
  otherBookingId = books.data[0].id;
  let pays = await req(admin, 'GET', `/api/payments?client_id=${OTHER_CLIENT}`);
  if (!pays.data.length) {
    const np = await req(admin, 'POST', '/api/payments', { client_id: OTHER_CLIENT, amount: 500, method: 'Cash', status: 'Paid', transaction_ref: 'SEC-SEED-1' });
    pays = { data: [np.data] };
  }
  otherPaymentId = pays.data[0].id;
  const staffList = await req(admin, 'GET', '/api/staff');
  otherUserId = staffList.data.find(u => u.client_id === OTHER_CLIENT).id;
  assert.ok(otherOrderId && otherProductId && otherCustomerId && otherWebsiteId && otherBookingId && otherPaymentId && otherUserId);
});

// ---------------- 1. IDOR / tenant isolation matrix ----------------
const IDOR_READS = [
  ['client detail', () => `/api/clients/${OTHER_CLIENT}`],
  ['client summary', () => `/api/clients/${OTHER_CLIENT}/summary`],
  ['foreign order', (t) => `/api/orders/${t.otherOrderId}`],
  ['foreign customer', (t) => `/api/customers/${t.otherCustomerId}`],
  ['foreign website', (t) => `/api/websites/${t.otherWebsiteId}`],
  ['website activity', (t) => `/api/websites/${t.otherWebsiteId}/activity`],
  ['foreign booking', (t) => `/api/bookings/${t.otherBookingId}`],
];
test('IDOR: cross-tenant reads are denied (403)', async () => {
  const t = { otherOrderId, otherCustomerId, otherWebsiteId, otherBookingId };
  for (const [label, mk] of IDOR_READS) {
    const r = await req(owner, 'GET', mk(t));
    assert.equal(r.status, 403, `${label} must be 403, got ${r.status}`);
  }
});

test('IDOR: cross-tenant writes are denied (403)', async () => {
  const cases = [
    ['update foreign order status', 'PUT', `/api/orders/${otherOrderId}/status`, { status: 'Completed' }],
    ['edit foreign order', 'PUT', `/api/orders/${otherOrderId}`, { customer_name: 'Hacker' }],
    ['delete foreign order', 'DELETE', `/api/orders/${otherOrderId}`, undefined],
    ['edit foreign customer', 'PUT', `/api/customers/${otherCustomerId}`, { name: 'Hacked' }],
    ['delete foreign customer', 'DELETE', `/api/customers/${otherCustomerId}`, undefined],
    ['edit foreign website', 'PUT', `/api/websites/${otherWebsiteId}`, { domain: 'evil.example' }],
    ['delete foreign website', 'DELETE', `/api/websites/${otherWebsiteId}`, undefined],
    ['edit foreign booking', 'PUT', `/api/bookings/${otherBookingId}`, { status: 'Cancelled' }],
    ['delete foreign booking', 'DELETE', `/api/bookings/${otherBookingId}`, undefined],
    ['refund foreign payment', 'PUT', `/api/payments/${otherPaymentId}/refund`, { refund_status: 'refunded' }],
    ['edit foreign user', 'PUT', `/api/staff/${otherUserId}`, { name: 'Hacked' }],
    ['delete foreign user', 'DELETE', `/api/staff/${otherUserId}`, undefined],
    ['delete foreign client', 'DELETE', `/api/clients/${OTHER_CLIENT}`, undefined],
    ['suspend foreign client', 'POST', `/api/clients/${OTHER_CLIENT}/suspend`, {}],
    ['edit foreign product', 'PUT', `/api/products/${otherProductId}`, { price: 1 }],
    ['delete foreign product', 'DELETE', `/api/products/${otherProductId}`, undefined],
  ];
  for (const [label, method, url, body] of cases) {
    const r = await req(owner, method, url, body);
    assert.equal(r.status, 403, `${label} must be 403, got ${r.status}: ${JSON.stringify(r.data)}`);
  }
});

test('IDOR: filtered lists never leak foreign rows', async () => {
  // orders with explicit client_id=OTHER ignored for client user
  const o = await req(owner, 'GET', `/api/orders?client_id=${OTHER_CLIENT}&limit=100`);
  assert.equal(o.status, 200);
  for (const row of o.data.rows) assert.equal(row.client_id, 1, 'order leaked from another tenant');
  const p = await req(owner, 'GET', `/api/products?client_id=${OTHER_CLIENT}`);
  for (const row of p.data) assert.equal(row.client_id, 1);
  const c = await req(owner, 'GET', `/api/customers?client_id=${OTHER_CLIENT}`);
  for (const row of c.data) assert.equal(row.client_id, 1);
  const pay = await req(owner, 'GET', `/api/payments?client_id=${OTHER_CLIENT}`);
  for (const row of pay.data) assert.equal(row.client_id, 1);
  const sub = await req(owner, 'GET', `/api/subscriptions?client_id=${OTHER_CLIENT}`);
  for (const row of sub.data) assert.equal(row.client_id, 1);
  const logs = await req(owner, 'GET', '/api/logs?limit=200');
  for (const row of logs.data) assert.notEqual(row.client_id, OTHER_CLIENT, 'foreign audit row leaked');
  // staff list scoped to own client
  const st = await req(owner, 'GET', '/api/staff');
  for (const u of st.data) assert.equal(u.client_id, 1);
  // search scoped
  const s = await req(owner, 'GET', '/api/search?q=shop');
  assert.equal((s.data.clients || []).length, 0, 'search leaked foreign clients');
  for (const w of s.data.websites || []) assert.equal(w.client_id, 1);
  // dashboard ignores client_id override
  const d = await req(owner, 'GET', `/api/dashboard/stats?client_id=${OTHER_CLIENT}`);
  assert.equal(d.data.clients, 1, 'dashboard leaked foreign client count');
  // analytics scoped: owner sales must equal admin's client-1 sales
  const own = await req(owner, 'GET', '/api/analytics/sales');
  const masterView = await req(admin, 'GET', '/api/analytics/sales?client_id=1');
  assert.equal(own.data.totals.revenue, masterView.data.totals.revenue);
  const foreign = await req(admin, 'GET', `/api/analytics/sales?client_id=${OTHER_CLIENT}`);
  assert.notEqual(own.data.totals.revenue, foreign.data.totals.revenue);
});

test('IDOR: master-only endpoints reject client users', async () => {
  for (const url of ['/api/system/health', '/api/system/security', '/api/system/metrics', '/api/system/errors', '/api/system/backups']) {
    const r = await req(owner, 'GET', url);
    assert.equal(r.status, 403, `${url} must be 403 for clients`);
  }
  assert.equal((await req(owner, 'POST', '/api/system/backup', {})).status, 403);
  assert.equal((await req(owner, 'PUT', '/api/settings', { system_name: 'pwned' })).status, 403);
  assert.equal((await req(owner, 'POST', '/api/clients', { name: 'X', domain: 'x.test', contact_email: 'x@y.z' })).status, 403);
  assert.equal((await req(staff, 'POST', '/api/clients', { name: 'X', domain: 'x.test', contact_email: 'x@y.z' })).status, 403);
});

// ---------------- 2. Privilege escalation ----------------
test('ESCALATION: client owner cannot mint platform admins', async () => {
  // pick a staff account inside client 1
  const list = await req(owner, 'GET', '/api/staff');
  const victim = list.data.find(u => u.role === 'CLIENT_STAFF');
  assert.ok(victim, 'need a CLIENT_STAFF victim');
  const r = await req(owner, 'PUT', `/api/staff/${victim.id}`, { role: 'SUPER_ADMIN' });
  assert.equal(r.status, 403, 'role escalation must be blocked');
  const after = await req(owner, 'GET', '/api/staff');
  assert.equal(after.data.find(u => u.id === victim.id).role, 'CLIENT_STAFF', 'role must be unchanged');
});

test('ESCALATION: client owner cannot grant wildcard permissions', async () => {
  const list = await req(owner, 'GET', '/api/staff');
  const victim = list.data.find(u => u.role === 'CLIENT_STAFF');
  const r = await req(owner, 'PUT', `/api/staff/${victim.id}`, { permissions: ['*', 'orders:view'] });
  assert.equal(r.status, 200);
  assert.ok(!r.data.permissions.includes('*'), 'wildcard must be stripped from client-admin grants');
  assert.ok(r.data.permissions.includes('orders:view'));
});

test('ESCALATION: client owner cannot create platform roles', async () => {
  const r = await req(owner, 'POST', '/api/staff', {
    email: `esc-${Date.now()}@evil.test`, password: 'Password1!', name: 'Evil', role: 'SUPER_ADMIN',
  });
  assert.equal(r.status, 403);
  const v2 = await req(owner, 'POST', '/api/staff', {
    email: `esc2-${Date.now()}@evil.test`, password: 'Password1!', name: 'Evil2', role: 'VELCOR_STAFF',
  });
  assert.equal(v2.status, 403);
});

test('ESCALATION: client staff cannot manage staff, clients or settings', async () => {
  assert.equal((await req(staff, 'GET', '/api/staff')).status, 403);
  assert.equal((await req(staff, 'POST', '/api/staff', { email: 'x@y.z', password: 'Password1!', name: 'X' })).status, 403);
  assert.equal((await req(staff, 'PUT', '/api/settings', { maintenance_mode: 'on' })).status, 403);
  assert.equal((await req(staff, 'PUT', '/api/clients/1', { name: 'Hijacked' })).status, 403);
  assert.equal((await req(staff, 'POST', '/api/websites', { name: 'x', domain: 'x.test' })).status, 403);
  // permission-gated reads
  assert.equal((await req(staff, 'GET', '/api/customers')).status, 403, 'customers:view not granted');
  assert.equal((await req(staff, 'GET', '/api/payments')).status, 403, 'payments:view not granted');
  assert.equal((await req(staff, 'GET', '/api/orders')).status, 200, 'orders:view granted');
});

// ---------------- 3. Mass assignment ----------------
test('MASS ASSIGNMENT: client_id injection is neutralised', async () => {
  const r = await req(owner, 'POST', '/api/orders', {
    client_id: OTHER_CLIENT, customer_name: 'Injected', items: [{ name: 'X', qty: 1, price: 10 }],
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.client_id, 1, 'order must belong to the requester tenant');
  const c = await req(owner, 'POST', '/api/customers', {
    client_id: OTHER_CLIENT, name: 'Injected', email: `inj-${Date.now()}@t.test`,
  });
  assert.equal(c.status, 201);
  assert.equal(c.data.client_id, 1);
  const w = await req(owner, 'POST', '/api/websites', { client_id: OTHER_CLIENT, name: 'W', domain: 'w.test' });
  assert.equal(w.status, 201);
  assert.equal(w.data.client_id, 1);
  // cleanup created rows in client 1
  await req(owner, 'DELETE', `/api/orders/${r.data.id}`);
  await req(owner, 'DELETE', `/api/customers/${c.data.id}`);
  await req(owner, 'DELETE', `/api/websites/${w.data.id}`);
});

test('MASS ASSIGNMENT: clients cannot self-escalate status/plan or website analytics', async () => {
  const before = (await req(admin, 'GET', `/api/clients/${OTHER_CLIENT === 1 ? 2 : 1}`)).data; // client 1
  const r = await req(owner, 'PUT', '/api/clients/1', { plan: 'Scale', status: 'Active', name: 'Velcor Bakery' });
  assert.equal(r.status, 200);
  assert.equal(r.data.plan, before.plan, 'plan is master-managed');
  const web = (await req(owner, 'GET', '/api/websites')).data[0];
  const wr = await req(owner, 'PUT', `/api/websites/${web.id}`, { status: 'Suspended', visitors: 9999999, revenue: 9999999, growth: 500, name: web.name });
  assert.equal(wr.status, 200);
  assert.equal(wr.data.visitors, web.visitors, 'analytics are master-managed');
  assert.equal(wr.data.status, web.status, 'status is master-managed');
  assert.equal(wr.data.revenue, web.revenue);
});

// ---------------- 4. SQL injection ----------------
test('SQL INJECTION: payloads in every filter are treated as data', async () => {
  const probes = [
    `/api/clients?sort=id%3BDELETE%20FROM%20users--&dir=asc`,
    `/api/clients?q=%27%20OR%20%271%27%3D%271`,
    `/api/orders?q=%27%3B%20DROP%20TABLE%20orders%3B--`,
    `/api/orders?status=%27%20UNION%20SELECT%20*%20FROM%20users--`,
    `/api/search?q=%27%3B%20DELETE%20FROM%20clients%3B--`,
    `/api/products?q=%25%27%20OR%201%3D1--`,
    `/api/customers?q=%27%3B%20UPDATE%20users%20SET%20role%3D%27SUPER_ADMIN%27--`,
    `/api/logs?action=%27%20OR%20%271%27%3D%271`,
    `/api/analytics/sales?from=2020-01-01%27%3B%20DELETE%20FROM%20orders%3B--`,
  ];
  for (const url of probes) {
    const r = await req(admin, 'GET', url);
    assert.ok(r.status === 200 || r.status === 400, `${url} → unexpected ${r.status}`);
  }
  // nothing was destroyed
  const users = await req(admin, 'GET', '/api/staff');
  assert.ok(users.data.length >= 8, 'users table intact');
  const clients = await req(admin, 'GET', '/api/clients?format=page&limit=100');
  assert.ok(clients.data.total >= 12, 'clients table intact');
  const orders = await req(admin, 'GET', '/api/orders?limit=1');
  assert.ok(orders.data.total >= 29, 'orders table intact');
});

// ---------------- 5. CSRF ----------------
test('CSRF: mutations require matching double-submit token', async () => {
  const noTok = await fetch(BASE + '/api/clients', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: [...admin].map(([k, v]) => `${k}=${v}`).join('; ') },
    body: JSON.stringify({ name: 'NoToken', domain: 'nt.test', contact_email: 'nt@t.test' }),
  });
  assert.equal(noTok.status, 403);
  const badTok = await fetch(BASE + '/api/clients', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', 'X-CSRF-Token': 'not-the-real-token',
      Cookie: [...admin].map(([k, v]) => `${k}=${v}`).join('; '),
    },
    body: JSON.stringify({ name: 'BadToken', domain: 'bt.test', contact_email: 'bt@t.test' }),
  });
  assert.equal(badTok.status, 403);
});

// ---------------- 6. JWT tampering ----------------
test('JWT: forged tokens are rejected', async () => {
  const wrongSecret = jwt.sign({ id: 1, role: 'SUPER_ADMIN', v: 0 }, 'attacker-secret-aaaaaaaaaaaaaaaaaaaa', { expiresIn: '1h' });
  const r1 = await req(new Map([['velcor_token', wrongSecret]]), 'GET', '/api/auth/me');
  assert.equal(r1.status, 401);
  // alg:none attack
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const none = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ id: 1, role: 'SUPER_ADMIN', exp: Math.floor(Date.now() / 1000) + 3600 })}.`;
  const r2 = await req(new Map([['velcor_token', none]]), 'GET', '/api/auth/me');
  assert.equal(r2.status, 401);
});

// ---------------- 7. Session revocation ----------------
test('SESSION: password change revokes outstanding sessions', async () => {
  // create a throwaway account, log in twice
  const email = `sess-${Date.now()}@velcor.test`;
  const created = await req(admin, 'POST', '/api/staff', { email, password: 'SessionPass1', name: 'Session Test', role: 'VELCOR_STAFF', permissions: ['orders:view'] });
  assert.equal(created.status, 201);
  const a = jar(); const b = jar();
  assert.equal((await req(a, 'POST', '/api/auth/login', { email, password: 'SessionPass1' })).status, 200);
  assert.equal((await req(b, 'POST', '/api/auth/login', { email, password: 'SessionPass1' })).status, 200);
  assert.equal((await req(a, 'GET', '/api/auth/me')).status, 200);
  // change password via session A → both old sessions die (A gets a fresh cookie in the response)
  const ch = await req(a, 'POST', '/api/auth/change-password', { current: 'SessionPass1', next: 'NewSessionPass2' });
  assert.equal(ch.status, 200);
  // session B (old token) must be revoked
  const bAfter = await req(b, 'GET', '/api/auth/me');
  assert.equal(bAfter.status, 401, 'other session must be revoked');
  // new password works
  const c = jar();
  assert.equal((await req(c, 'POST', '/api/auth/login', { email, password: 'NewSessionPass2' })).status, 200);
  await req(admin, 'DELETE', `/api/staff/${created.data.id}`);
});

// ---------------- 8. Upload abuse ----------------
test('UPLOAD: dangerous or oversized payloads rejected', async () => {
  const svg = await req(owner, 'POST', '/api/upload', { data: 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64'), filename: 'x.svg' });
  assert.equal(svg.status, 400, 'SVG must be rejected (stored-XSS vector)');
  const notImage = await req(owner, 'POST', '/api/upload', { data: 'data:text/plain;base64,aGk=', filename: 'x.txt' });
  assert.equal(notImage.status, 400);
  const fake = await req(owner, 'POST', '/api/upload', { data: 'not-a-data-url', filename: 'x.png' });
  assert.equal(fake.status, 400);
  const big = 'data:image/png;base64,' + 'A'.repeat(5.5 * 1024 * 1024);
  const tooBig = await req(owner, 'POST', '/api/upload', { data: big, filename: 'big.png' });
  assert.equal(tooBig.status, 400, 'oversized upload must be rejected');
});

// ---------------- 9. Maintenance mode ----------------
test('MAINTENANCE: clients blocked, masters and auth still work', async () => {
  const on = await req(admin, 'PUT', '/api/settings', { maintenance_mode: 'on' });
  assert.equal(on.status, 200);
  const blocked = await req(owner, 'GET', '/api/orders');
  assert.equal(blocked.status, 503, 'client data calls must be 503 during maintenance');
  const masterOk = await req(admin, 'GET', '/api/orders?limit=1');
  assert.equal(masterOk.status, 200, 'masters keep working');
  const loginOk = await req(jar(), 'POST', '/api/auth/login', { email: 'bakery@velcor.com', password: 'Client@123' });
  assert.equal(loginOk.status, 200, 'auth endpoints stay up');
  const off = await req(admin, 'PUT', '/api/settings', { maintenance_mode: 'off' });
  assert.equal(off.status, 200);
  const after = await req(owner, 'GET', '/api/orders?limit=1');
  assert.equal(after.status, 200, 'traffic restored after maintenance');
});

// ---------------- 10. Account protection ----------------
test('LOCKOUT: five failed logins lock the account (correct password too)', async () => {
  const email = `lock-${Date.now()}@velcor.test`;
  await req(admin, 'POST', '/api/staff', { email, password: 'LockPass123', name: 'Lock Me', role: 'VELCOR_STAFF', permissions: [] });
  for (let i = 0; i < 5; i++) assert.equal((await req(jar(), 'POST', '/api/auth/login', { email, password: 'wrong' + i })).status, 401);
  const locked = await req(jar(), 'POST', '/api/auth/login', { email, password: 'LockPass123' });
  assert.equal(locked.status, 423);
});
