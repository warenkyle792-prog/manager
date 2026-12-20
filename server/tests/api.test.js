// VELCOR API integration tests — spawns the real server on a test port with a
// fresh PostgreSQL (PGlite) database, then exercises auth, RBAC, tenant
// isolation, CRUD, order lifecycle, uploads, analytics and system endpoints.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3999;
const BASE = `http://127.0.0.1:${PORT}`;
const DB_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'velcor-test-'));
let proc;

// ---------- tiny cookie jar ----------
function jar() { return new Map(); }
async function req(j, method, urlPath, body, opts = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const cookies = [...j.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  if (cookies) headers.Cookie = cookies;
  if (j.has('velcor_csrf') && !['GET', 'HEAD'].includes(method)) headers['X-CSRF-Token'] = j.get('velcor_csrf');
  const res = await fetch(BASE + urlPath, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
  for (const c of res.headers.getSetCookie?.() || []) {
    const [kv] = c.split(';');
    const i = kv.indexOf('=');
    j.set(kv.slice(0, i), kv.slice(i + 1));
  }
  let data = null;
  const text = await res.text();
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, headers: res.headers };
}

before(async () => {
  proc = spawn('node', [path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), DB_PATH: DB_DIR, JWT_SECRET: 'test-secret-not-for-production-32ch' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  proc.stdout.on('data', d => { output += d; });
  proc.stderr.on('data', d => { output += d; });
  // wait for health
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return;
    } catch {}
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('server did not start:\n' + output);
});

after(() => {
  if (proc) proc.kill('SIGTERM');
  fs.rmSync(DB_DIR, { recursive: true, force: true });
});

const admin = jar();
const owner = jar();   // bakery@velcor.com (client 1)
const staffJ = jar();  // bakerystaff@velcor.com (client staff, limited perms)

test('health endpoint', async () => {
  const r = await req(jar(), 'GET', '/api/health');
  assert.equal(r.status, 200);
  assert.equal(r.data.ok, true);
});

test('admin login succeeds', async () => {
  const r = await req(admin, 'POST', '/api/auth/login', { email: 'admin@velcor.com', password: 'Admin@123' });
  assert.equal(r.status, 200);
  assert.equal(r.data.user.role, 'SUPER_ADMIN');
  assert.ok(admin.has('velcor_token'), 'session cookie set');
});

test('wrong password rejected', async () => {
  const r = await req(jar(), 'POST', '/api/auth/login', { email: 'admin@velcor.com', password: 'nope' });
  assert.equal(r.status, 401);
});

test('unauthenticated API access rejected', async () => {
  const r = await req(jar(), 'GET', '/api/clients');
  assert.equal(r.status, 401);
});

test('CSRF required on mutations', async () => {
  const j = jar();
  await req(j, 'GET', '/api/health'); // obtain csrf cookie
  const headers = { 'Content-Type': 'application/json', Cookie: [...j].map(([k, v]) => `${k}=${v}`).join('; ') };
  const res = await fetch(BASE + '/api/clients', { method: 'POST', headers, body: '{}' });
  assert.equal(res.status, 403);
});

test('dashboard stats returns real aggregates', async () => {
  const r = await req(admin, 'GET', '/api/dashboard/stats');
  assert.equal(r.status, 200);
  assert.ok(r.data.clients >= 12);
  assert.ok(r.data.series.length === 30);
  assert.ok(Array.isArray(r.data.dist));
  assert.equal(r.data.health.db, 'ok');
});

test('clients list supports pagination + sorting', async () => {
  const r = await req(admin, 'GET', '/api/clients?format=page&page=1&limit=5&sort=name&dir=asc');
  assert.equal(r.status, 200);
  assert.ok(r.data.total >= 12);
  assert.equal(r.data.rows.length, 5);
  const names = r.data.rows.map(c => c.name);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));
});

let newClientId;
test('create client (with website + owner account)', async () => {
  const r = await req(admin, 'POST', '/api/clients', {
    name: 'Integration Cafe', domain: 'intcafe.test', business_type: 'Café', plan: 'Growth',
    contact_email: 'owner@intcafe.test', modules: ['orders', 'menu', 'customers', 'reports', 'settings'],
    owner_email: 'owner@intcafe.test', owner_password: 'OwnerPass1', owner_name: 'Int Owner',
  });
  assert.equal(r.status, 201);
  newClientId = r.data.id;
  const ws = await req(admin, 'GET', '/api/websites');
  assert.ok(ws.data.some(w => w.client_id === newClientId && w.domain === 'intcafe.test'));
});

test('client owner login works', async () => {
  const r = await req(owner, 'POST', '/api/auth/login', { email: 'bakery@velcor.com', password: 'Client@123' });
  assert.equal(r.status, 200);
  assert.equal(r.data.user.role, 'CLIENT_OWNER');
});

test('TENANT ISOLATION: owner sees only own client', async () => {
  const r = await req(owner, 'GET', '/api/clients');
  assert.equal(r.status, 200);
  assert.equal(r.data.length, 1);
  assert.equal(r.data[0].name, 'Velcor Bakery');
});

test('TENANT ISOLATION: IDOR on client id denied', async () => {
  const r = await req(owner, 'GET', '/api/clients/4');
  assert.equal(r.status, 403);
});

test('TENANT ISOLATION: owner orders scoped to own client', async () => {
  const r = await req(owner, 'GET', '/api/orders');
  assert.equal(r.status, 200);
  assert.ok(r.data.rows.length > 0);
  for (const o of r.data.rows) assert.equal(o.client_id, 1);
});

test('TENANT ISOLATION: master endpoints denied for client', async () => {
  const r = await req(owner, 'GET', '/api/system/health');
  assert.equal(r.status, 403);
});

test('orders list returns paged shape with counts', async () => {
  const r = await req(admin, 'GET', '/api/orders?limit=10');
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.data.rows));
  assert.ok(typeof r.data.total === 'number');
});

let createdOrderId;
test('create order computes total server-side from items', async () => {
  const r = await req(owner, 'POST', '/api/orders', {
    customer_name: 'Integration Buyer', customer_email: 'buyer@test.com', fulfillment: 'delivery',
    address: '1 Test Lane', items: [{ name: 'Sourdough Loaf', qty: 2, price: 450 }, { name: 'Croissant', qty: 3, price: 180 }],
  });
  assert.equal(r.status, 201);
  createdOrderId = r.data.id;
  assert.equal(r.data.total, 2 * 450 + 3 * 180);
  assert.equal(r.data.fulfillment, 'delivery');
});

test('order detail includes items + history', async () => {
  const r = await req(owner, 'GET', `/api/orders/${createdOrderId}`);
  assert.equal(r.status, 200);
  assert.equal(r.data.items.length, 2);
  assert.ok(r.data.history.length >= 1);
  assert.equal(r.data.history[0].to_status, 'Pending');
});

test('order status change writes history event', async () => {
  const r = await req(owner, 'PUT', `/api/orders/${createdOrderId}/status`, { status: 'Out for Delivery' });
  assert.equal(r.status, 200);
  assert.equal(r.data.status, 'Out for Delivery');
  const d = await req(owner, 'GET', `/api/orders/${createdOrderId}`);
  assert.ok(d.data.history.some(h => h.to_status === 'Out for Delivery'));
});

test('invalid order status rejected', async () => {
  const r = await req(owner, 'PUT', `/api/orders/${createdOrderId}/status`, { status: 'Bogus' });
  assert.equal(r.status, 400);
});

test('CLIENT_STAFF permission enforcement (view yes, create no)', async () => {
  const r = await req(staffJ, 'POST', '/api/auth/login', { email: 'bakerystaff@velcor.com', password: 'Client@123' });
  assert.equal(r.status, 200);
  const view = await req(staffJ, 'GET', '/api/orders');
  assert.equal(view.status, 200);
  const create = await req(staffJ, 'POST', '/api/orders', { customer_name: 'X', items: [{ name: 'A', qty: 1, price: 1 }] });
  assert.equal(create.status, 403);
  const customers = await req(staffJ, 'GET', '/api/customers');
  assert.equal(customers.status, 403); // no customers:view permission
});

test('categories CRUD + duplicate rejected', async () => {
  const r = await req(owner, 'POST', '/api/categories', { name: 'Integration Cat' });
  assert.equal(r.status, 201);
  const dup = await req(owner, 'POST', '/api/categories', { name: 'Integration Cat' });
  assert.equal(dup.status, 400);
  const list = await req(owner, 'GET', '/api/categories');
  assert.ok(list.data.some(c => c.name === 'Integration Cat'));
});

test('product create + image upload + static serving', async () => {
  // 1x1 transparent PNG
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const up = await req(owner, 'POST', '/api/upload', { data: png, filename: 'test.png' });
  assert.equal(up.status, 201);
  assert.ok(up.data.url.startsWith('/uploads/'));
  const file = await fetch(BASE + up.data.url);
  assert.equal(file.status, 200);
  const p = await req(owner, 'POST', '/api/products', {
    name: 'Integration Loaf', sku: 'INT-001', price: 500, stock: 10, category: 'Breads',
    description: 'Test product', image: up.data.url,
  });
  assert.equal(p.status, 201);
  assert.equal(p.data.image, up.data.url);
  const list = await req(owner, 'GET', '/api/products?q=integration');
  assert.ok(list.data.some(x => x.sku === 'INT-001'));
});

test('payments: manual record + refund tracking (no gateway simulation)', async () => {
  const r = await req(owner, 'POST', '/api/payments', { amount: 1250, method: 'M-Pesa', status: 'Paid', transaction_ref: 'MAN-TEST-1' });
  assert.equal(r.status, 201);
  assert.equal(r.data.gateway, 'Manual');
  assert.equal(r.data.refund_status, 'none');
  const rf = await req(owner, 'PUT', `/api/payments/${r.data.id}/refund`, { refund_status: 'requested' });
  assert.equal(rf.status, 200);
  assert.equal(rf.data.refund_status, 'requested');
  const bad = await req(owner, 'PUT', `/api/payments/${r.data.id}/refund`, { refund_status: 'instant-cash' });
  assert.equal(bad.status, 400);
});

test('bookings: create + status update + isolation', async () => {
  const r = await req(admin, 'POST', '/api/bookings', {
    client_id: newClientId, customer_name: 'Booker', service: 'Consultation',
    scheduled_at: new Date(Date.now() + 86400000).toISOString(),
  });
  assert.equal(r.status, 201);
  const up = await req(admin, 'PUT', `/api/bookings/${r.data.id}`, { status: 'Confirmed' });
  assert.equal(up.data.status, 'Confirmed');
  // bakery owner (different client) cannot see it
  const list = await req(owner, 'GET', '/api/bookings');
  assert.ok(!list.data.some(b => b.id === r.data.id));
});

test('analytics sales + CSV export', async () => {
  const s = await req(admin, 'GET', '/api/analytics/sales');
  assert.equal(s.status, 200);
  assert.ok(typeof s.data.totals.revenue === 'number');
  const cookies = [...admin].map(([k, v]) => `${k}=${v}`).join('; ');
  const res = await fetch(`${BASE}/api/analytics/export?report=orders`, { headers: { Cookie: cookies } });
  assert.equal(res.status, 200);
  assert.ok(res.headers.get('content-type').includes('text/csv'));
  const text = await res.text();
  assert.ok(text.startsWith('ref,customer_name,total,status,fulfillment,date'));
  assert.ok(text.split('\n').length > 5);
});

test('product performance uses real order_items links', async () => {
  const r = await req(admin, 'GET', '/api/analytics/products');
  assert.equal(r.status, 200);
  assert.ok(r.data.length > 0);
  assert.ok(r.data.some(p => p.sold > 0), 'seeded orders link to products');
});

test('system health reports PostgreSQL + migrations', async () => {
  const r = await req(admin, 'GET', '/api/system/health');
  assert.equal(r.status, 200);
  assert.equal(r.data.db, 'ok');
  assert.ok(r.data.engine.includes('PostgreSQL'));
  assert.ok(r.data.migrations.length >= 4);
  assert.ok(r.data.counts.orders > 0);
});

test('security events + api metrics recorded', async () => {
  const sec = await req(admin, 'GET', '/api/system/security');
  assert.equal(sec.status, 200);
  assert.ok(sec.data.some(e => e.action === 'LOGIN_FAILED'), 'failed logins recorded');
  const met = await req(admin, 'GET', '/api/system/metrics');
  assert.equal(met.status, 200);
  assert.ok(met.data.totals.calls > 0);
});

test('password recovery flow (forgot → reset → login)', async () => {
  const j = jar();
  const f = await req(j, 'POST', '/api/auth/forgot', { email: 'owner@intcafe.test' });
  assert.equal(f.status, 200);
  assert.ok(f.data.dev_token, 'dev token issued');
  const r = await req(j, 'POST', '/api/auth/reset', { token: f.data.dev_token, password: 'NewPass123' });
  assert.equal(r.status, 200);
  const login = await req(jar(), 'POST', '/api/auth/login', { email: 'owner@intcafe.test', password: 'NewPass123' });
  assert.equal(login.status, 200);
});

test('search is tenant-scoped for client users', async () => {
  const own = await req(owner, 'GET', '/api/search?q=velcor');
  assert.equal(own.status, 200);
  // bakery owner must not see other clients in search results
  for (const c of own.data.clients || []) assert.equal(c.name, 'Velcor Bakery');
  const m = await req(admin, 'GET', '/api/search?q=velcor');
  assert.ok(m.data.clients.length > 1, 'master sees all clients');
});

test('suspend blocks client login; reactivate restores it', async () => {
  const susp = await req(admin, 'POST', `/api/clients/${newClientId}/suspend`, {});
  assert.equal(susp.status, 200);
  // password was rotated by the recovery-flow test
  const blocked = await req(jar(), 'POST', '/api/auth/login', { email: 'owner@intcafe.test', password: 'NewPass123' });
  assert.equal(blocked.status, 403);
  const react = await req(admin, 'POST', `/api/clients/${newClientId}/reactivate`, {});
  assert.equal(react.status, 200);
  const ok = await req(jar(), 'POST', '/api/auth/login', { email: 'owner@intcafe.test', password: 'NewPass123' });
  assert.equal(ok.status, 200);
});

test('login lockout after 5 failed attempts', async () => {
  const email = 'lockme@test.velcor';
  // create a throwaway staff account owned by super admin
  await req(admin, 'POST', '/api/staff', { email, password: 'LockPass123', name: 'Lock Target', role: 'VELCOR_STAFF' });
  for (let i = 0; i < 5; i++) {
    const r = await req(jar(), 'POST', '/api/auth/login', { email, password: 'wrong-pass-' + i });
    assert.equal(r.status, 401);
  }
  // even with the CORRECT password the account is now locked
  const r = await req(jar(), 'POST', '/api/auth/login', { email, password: 'LockPass123' });
  assert.equal(r.status, 423);
});

test('audit log records admin actions', async () => {
  const r = await req(admin, 'GET', '/api/logs?limit=200');
  assert.equal(r.status, 200);
  const actions = r.data.map(l => l.action);
  for (const a of ['LOGIN', 'CLIENT_CREATED', 'ORDER_CREATED', 'ORDER_STATUS', 'PAYMENT_RECORDED', 'STAFF_CREATED']) {
    assert.ok(actions.includes(a), `audit contains ${a}`);
  }
});
