#!/usr/bin/env node
// VELCOR database verification — relationships, duplicates, orphans, status
// values, index coverage, migration history. Exits non-zero on any problem.
//
// Usage:  npm run db:verify
// If the API is running (exclusive PGlite lock), the data directory is copied
// to a temp dir first and verified there — never touches live data.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DB_PATH = path.resolve(ROOT, process.env.DB_PATH || 'server/data/velcor-pg');
const { PGlite } = await import('@electric-sql/pglite');

let dir = DB_PATH;
let temp = null;
let live = null;
try {
  live = new PGlite(DB_PATH);
  await live.query('SELECT 1'); // acquires the lock; fails if the API holds it
} catch {
  if (live) { try { await live.close(); } catch {} live = null; }
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'velcor-verify-'));
  fs.cpSync(DB_PATH, temp, { recursive: true });
  dir = temp;
  console.log('ℹ️  API is running — verifying a snapshot copy instead of the live directory.');
}
const db = live || new PGlite(dir);

const problems = [];
const notes = [];
const q = async (sql) => (await db.query(sql)).rows;

try {
  // --- migration history ---
  const migrations = await q('SELECT name FROM migrations ORDER BY id');
  notes.push(`migrations applied: ${migrations.map(m => m.name).join(', ')}`);
  if (migrations.length < 5) problems.push(`expected ≥5 migrations, found ${migrations.length}`);

  // --- required tables ---
  const required = ['clients','users','websites','orders','order_items','order_events','products','categories',
    'customers','payments','bookings','subscriptions','audit_logs','notifications','settings',
    'error_logs','api_metrics','migrations'];
  const tables = (await q(`SELECT tablename FROM pg_tables WHERE schemaname='public'`)).map(r => r.tablename);
  for (const t of required) if (!tables.includes(t)) problems.push(`missing table: ${t}`);

  // --- foreign keys: every tenant table points at clients with a delete rule ---
  const fks = await q(`SELECT conrelid::regclass::text AS tbl, pg_get_constraintdef(oid) AS def
    FROM pg_constraint WHERE contype='f' AND connamespace='public'::regnamespace`);
  const tenantTables = ['users','websites','orders','products','customers','payments','bookings','subscriptions','categories'];
  for (const t of tenantTables) {
    const fk = fks.find(f => f.tbl === t && f.def.includes('clients(id)'));
    if (!fk) problems.push(`no FK to clients on ${t}`);
    else if (!fk.def.includes('ON DELETE')) problems.push(`${t}→clients FK has no ON DELETE rule`);
  }
  const orderFks = fks.filter(f => f.tbl === 'order_items' || f.tbl === 'order_events');
  if (orderFks.length < 2) problems.push('order_items/order_events FKs to orders missing');

  // --- duplicates ---
  const dups = [
    ['users.email', 'SELECT email FROM users GROUP BY email HAVING COUNT(*)>1'],
    ['clients.slug', 'SELECT slug FROM clients GROUP BY slug HAVING COUNT(*)>1'],
    ['orders.ref', 'SELECT ref FROM orders GROUP BY ref HAVING COUNT(*)>1'],
    ['products(client_id,sku)', 'SELECT client_id, sku FROM products GROUP BY client_id, sku HAVING COUNT(*)>1'],
    ['customers(client_id,email)', 'SELECT client_id, email FROM customers GROUP BY client_id, email HAVING COUNT(*)>1'],
    ['categories(client_id,name)', 'SELECT client_id, name FROM categories GROUP BY client_id, name HAVING COUNT(*)>1'],
  ];
  for (const [label, sql] of dups) {
    const rows = await q(sql);
    if (rows.length) problems.push(`duplicate ${label}: ${rows.length} group(s)`);
  }

  // --- referential integrity (logical orphans) ---
  const orphanChecks = [
    ['orders→clients', 'SELECT COUNT(*)::int c FROM orders o WHERE NOT EXISTS(SELECT 1 FROM clients c WHERE c.id=o.client_id)'],
    ['products→clients', 'SELECT COUNT(*)::int c FROM products p WHERE NOT EXISTS(SELECT 1 FROM clients c WHERE c.id=p.client_id)'],
    ['users→clients', 'SELECT COUNT(*)::int c FROM users u WHERE u.client_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM clients c WHERE c.id=u.client_id)'],
    ['order_items→orders', 'SELECT COUNT(*)::int c FROM order_items i WHERE NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=i.order_id)'],
    ['order_events→orders', 'SELECT COUNT(*)::int c FROM order_events e WHERE NOT EXISTS(SELECT 1 FROM orders o WHERE o.id=e.order_id)'],
    ['payments→clients', 'SELECT COUNT(*)::int c FROM payments p WHERE NOT EXISTS(SELECT 1 FROM clients c WHERE c.id=p.client_id)'],
    ['bookings→clients', 'SELECT COUNT(*)::int c FROM bookings b WHERE NOT EXISTS(SELECT 1 FROM clients c WHERE c.id=b.client_id)'],
    ['orders without items', 'SELECT COUNT(*)::int c FROM orders o WHERE NOT EXISTS(SELECT 1 FROM order_items i WHERE i.order_id=o.id)'],
  ];
  for (const [label, sql] of orphanChecks) {
    const r = (await q(sql))[0];
    if (r.c > 0) problems.push(`${label}: ${r.c} orphaned row(s)`);
  }

  // --- tenant isolation at the data level: every business row has a client ---
  const nullClient = (await q(`SELECT
      (SELECT COUNT(*)::int FROM orders WHERE client_id IS NULL) o,
      (SELECT COUNT(*)::int FROM products WHERE client_id IS NULL) p,
      (SELECT COUNT(*)::int FROM customers WHERE client_id IS NULL) c`))[0];
  if (nullClient.o || nullClient.p || nullClient.c) problems.push(`rows with NULL client_id: ${JSON.stringify(nullClient)}`);

  // --- status values respect CHECK constraints (constraints exist from 005) ---
  const constraints = await q(`SELECT conname FROM pg_constraint WHERE contype='c' AND connamespace='public'::regnamespace`);
  const expectedChecks = ['chk_orders_status','chk_orders_fulfillment','chk_clients_status','chk_websites_status',
    'chk_bookings_status','chk_payments_status','chk_products_status','chk_subscriptions_status'];
  for (const c of expectedChecks) if (!constraints.some(x => x.conname === c)) problems.push(`missing CHECK constraint: ${c}`);

  // --- index coverage on hot paths ---
  const indexes = await q(`SELECT indexname FROM pg_indexes WHERE schemaname='public'`);
  const idx = new Set(indexes.map(i => i.indexname));
  for (const need of ['idx_orders_client','idx_orders_status','idx_orders_created','idx_order_items_order',
    'idx_products_client','idx_customers_client','idx_payments_client','idx_audit_client','idx_users_client',
    'idx_websites_client','idx_bookings_client','uq_products_client_sku']) {
    if (!idx.has(need)) problems.push(`missing index: ${need}`);
  }

  // --- counts summary ---
  const counts = (await q(`SELECT
    (SELECT COUNT(*)::int FROM clients) clients, (SELECT COUNT(*)::int FROM users) users,
    (SELECT COUNT(*)::int FROM orders) orders, (SELECT COUNT(*)::int FROM order_items) items,
    (SELECT COUNT(*)::int FROM products) products, (SELECT COUNT(*)::int FROM customers) customers,
    (SELECT COUNT(*)::int FROM payments) payments, (SELECT COUNT(*)::int FROM audit_logs) audit,
    (SELECT COUNT(*)::int FROM api_metrics) metrics`))[0];
  notes.push(`row counts: ${JSON.stringify(counts)}`);
  if (counts.clients === 0) notes.push('database is empty (fresh production install)');
} finally {
  try { await db.close(); } catch {}
  if (temp) fs.rmSync(temp, { recursive: true, force: true });
}

console.log('\n=== VELCOR DB verification ===');
for (const n of notes) console.log('  • ' + n);
if (problems.length) {
  console.log('\n❌ PROBLEMS:');
  for (const p of problems) console.log('  ✗ ' + p);
  process.exit(1);
} else {
  console.log('\n✅ All database checks passed.');
}
