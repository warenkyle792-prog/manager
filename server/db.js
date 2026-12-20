// VELCOR data layer — PostgreSQL (PGlite, real PG engine) with a migration runner.
// In production swap PGlite for `pg` Pool — SQL is standard PostgreSQL, all
// queries are parameterized ($1, $2, ...).
import { PGlite } from '@electric-sql/pglite';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'velcor-pg');

fs.mkdirSync(DB_PATH, { recursive: true });

export const db = new PGlite(DB_PATH);

// ---------- query helpers ----------
export async function q(sql, params = []) {
  const r = await db.query(sql, params);
  return r.rows;
}
export async function one(sql, params = []) {
  const r = await db.query(sql, params);
  return r.rows[0] || null;
}
export async function run(sql, params = []) {
  const r = await db.query(sql, params);
  return { rows: r.rows, affectedRows: r.affectedRows ?? 0 };
}

// JSON column helper: PGlite returns parsed jsonb; tolerate plain strings.
export function j(v, d) {
  if (v === null || v === undefined) return d;
  if (typeof v === 'string') { try { return JSON.parse(v); } catch { return d; } }
  return v;
}
// Format Date columns for API output.
export function fmt(r) {
  if (!r) return r;
  const out = { ...r };
  for (const k of Object.keys(out)) {
    if (out[k] instanceof Date) {
      const d = out[k];
      const p = (n) => String(n).padStart(2, '0');
      out[k] = `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
    }
  }
  return out;
}
export const fmtAll = (rows) => rows.map(fmt);

// ---------- migrations ----------
const MIGRATIONS = [
  {
    name: '001_init_core',
    sql: `
CREATE TABLE IF NOT EXISTS clients (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  domain TEXT NOT NULL,
  business_type TEXT NOT NULL DEFAULT 'Retail',
  plan TEXT NOT NULL DEFAULT 'Starter',
  status TEXT NOT NULL DEFAULT 'Active',
  modules JSONB NOT NULL DEFAULT '["orders","products","customers","payments","reports","settings"]',
  contact_email TEXT NOT NULL,
  phone TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  client_id INTEGER REFERENCES clients(id) ON DELETE CASCADE,
  permissions JSONB NOT NULL DEFAULT '[]',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  reset_token_hash TEXT,
  reset_expires TIMESTAMPTZ,
  last_login TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS websites (
  id SERIAL PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  domain TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Online',
  visitors INTEGER NOT NULL DEFAULT 0,
  revenue INTEGER NOT NULL DEFAULT 0,
  growth REAL NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  website_id INTEGER REFERENCES websites(id) ON DELETE SET NULL,
  ref TEXT UNIQUE NOT NULL,
  customer_name TEXT NOT NULL,
  customer_email TEXT DEFAULT '',
  items JSONB NOT NULL DEFAULT '[]',
  total INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS products (
  id SERIAL PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sku TEXT NOT NULL,
  price INTEGER NOT NULL DEFAULT 0,
  stock INTEGER NOT NULL DEFAULT 0,
  category TEXT DEFAULT 'General',
  status TEXT NOT NULL DEFAULT 'Active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS customers (
  id SERIAL PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT DEFAULT '',
  total_spent INTEGER NOT NULL DEFAULT 0,
  orders_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS payments (
  id SERIAL PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
  amount INTEGER NOT NULL DEFAULT 0,
  method TEXT NOT NULL DEFAULT 'M-Pesa',
  status TEXT NOT NULL DEFAULT 'Paid',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  user_id INTEGER,
  client_id INTEGER,
  action TEXT NOT NULL,
  details TEXT DEFAULT '',
  ip TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);`
  },
  {
    name: '002_phase1',
    sql: `
-- order lifecycle + fulfillment + history
ALTER TABLE orders ADD COLUMN IF NOT EXISTS fulfillment TEXT NOT NULL DEFAULT 'pickup';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS address TEXT DEFAULT '';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS scheduled_for TIMESTAMPTZ;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS order_items (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  qty INTEGER NOT NULL DEFAULT 1,
  price INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS order_events (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  note TEXT DEFAULT '',
  user_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- categories, product extras
CREATE TABLE IF NOT EXISTS categories (
  id SERIAL PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(client_id, name)
);
ALTER TABLE products ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '';
ALTER TABLE products ADD COLUMN IF NOT EXISTS image TEXT DEFAULT '';
ALTER TABLE products ADD COLUMN IF NOT EXISTS available BOOLEAN NOT NULL DEFAULT TRUE;
-- payments: transaction refs + refunds (manual records only; no gateway simulation)
ALTER TABLE payments ADD COLUMN IF NOT EXISTS transaction_ref TEXT DEFAULT '';
ALTER TABLE payments ADD COLUMN IF NOT EXISTS refund_status TEXT NOT NULL DEFAULT 'none';
ALTER TABLE payments ADD COLUMN IF NOT EXISTS gateway TEXT NOT NULL DEFAULT 'Manual';
-- subscriptions / service plans
CREATE TABLE IF NOT EXISTS subscriptions (
  id SERIAL PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  plan TEXT NOT NULL DEFAULT 'Starter',
  status TEXT NOT NULL DEFAULT 'Active',
  amount INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- website configuration + per-website modules
ALTER TABLE websites ADD COLUMN IF NOT EXISTS config JSONB NOT NULL DEFAULT '{}';
ALTER TABLE websites ADD COLUMN IF NOT EXISTS modules JSONB NOT NULL DEFAULT '[]';
-- service bookings
CREATE TABLE IF NOT EXISTS bookings (
  id SERIAL PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  customer_name TEXT NOT NULL,
  customer_contact TEXT DEFAULT '',
  service TEXT NOT NULL,
  scheduled_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending',
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- system monitoring
CREATE TABLE IF NOT EXISTS error_logs (
  id SERIAL PRIMARY KEY,
  message TEXT NOT NULL,
  stack TEXT DEFAULT '',
  path TEXT DEFAULT '',
  method TEXT DEFAULT '',
  user_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS api_metrics (
  id SERIAL PRIMARY KEY,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  status INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  user_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);`
  },
  {
    name: '003_indexes',
    sql: `
CREATE INDEX IF NOT EXISTS idx_users_client ON users(client_id);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_websites_client ON websites(client_id);
CREATE INDEX IF NOT EXISTS idx_orders_client ON orders(client_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_events_order ON order_events(order_id);
CREATE INDEX IF NOT EXISTS idx_products_client ON products(client_id);
CREATE INDEX IF NOT EXISTS idx_categories_client ON categories(client_id);
CREATE INDEX IF NOT EXISTS idx_customers_client ON customers(client_id);
CREATE INDEX IF NOT EXISTS idx_payments_client ON payments(client_id);
CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id);
CREATE INDEX IF NOT EXISTS idx_audit_client ON audit_logs(client_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_bookings_client ON bookings(client_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_client ON subscriptions(client_id);
CREATE INDEX IF NOT EXISTS idx_api_metrics_created ON api_metrics(created_at);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);`
  },
  {
    name: '004_product_category_fk',
    sql: `
ALTER TABLE products ADD COLUMN IF NOT EXISTS category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);`
  },
  {
    // Phase 2 hardening: session revocation, integrity constraints, uniqueness.
    // All statements are re-runnable (DO blocks / IF NOT EXISTS); data was
    // verified clean before these constraints were introduced.
    name: '005_phase2_hardening',
    sql: `
-- session revocation: JWT carries this version; bumping it invalidates all sessions
ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;

-- status integrity (application already validates; database enforces too)
DO $$ BEGIN
  UPDATE orders SET status='Pending' WHERE status NOT IN ('Pending','Confirmed','Processing','Ready for Pickup','Out for Delivery','Completed','Cancelled');
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='chk_orders_status') THEN
    ALTER TABLE orders ADD CONSTRAINT chk_orders_status CHECK (status IN ('Pending','Confirmed','Processing','Ready for Pickup','Out for Delivery','Completed','Cancelled'));
  END IF;
END $$;
DO $$ BEGIN
  UPDATE orders SET fulfillment='pickup' WHERE fulfillment NOT IN ('pickup','delivery');
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='chk_orders_fulfillment') THEN
    ALTER TABLE orders ADD CONSTRAINT chk_orders_fulfillment CHECK (fulfillment IN ('pickup','delivery'));
  END IF;
END $$;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='chk_orders_total') THEN
    ALTER TABLE orders ADD CONSTRAINT chk_orders_total CHECK (total >= 0);
  END IF;
END $$;
DO $$ BEGIN
  UPDATE clients SET status='Active' WHERE status NOT IN ('Active','Pending','Suspended');
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='chk_clients_status') THEN
    ALTER TABLE clients ADD CONSTRAINT chk_clients_status CHECK (status IN ('Active','Pending','Suspended'));
  END IF;
END $$;
DO $$ BEGIN
  UPDATE websites SET status='Online' WHERE status NOT IN ('Online','Pending','Suspended');
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='chk_websites_status') THEN
    ALTER TABLE websites ADD CONSTRAINT chk_websites_status CHECK (status IN ('Online','Pending','Suspended'));
  END IF;
END $$;
DO $$ BEGIN
  UPDATE bookings SET status='Pending' WHERE status NOT IN ('Pending','Confirmed','Completed','Cancelled');
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='chk_bookings_status') THEN
    ALTER TABLE bookings ADD CONSTRAINT chk_bookings_status CHECK (status IN ('Pending','Confirmed','Completed','Cancelled'));
  END IF;
END $$;
DO $$ BEGIN
  UPDATE payments SET status='Paid' WHERE status NOT IN ('Paid','Pending','Failed');
  UPDATE payments SET refund_status='none' WHERE refund_status NOT IN ('none','requested','refunded');
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='chk_payments_status') THEN
    ALTER TABLE payments ADD CONSTRAINT chk_payments_status CHECK (status IN ('Paid','Pending','Failed') AND refund_status IN ('none','requested','refunded'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='chk_payments_amount') THEN
    ALTER TABLE payments ADD CONSTRAINT chk_payments_amount CHECK (amount >= 0);
  END IF;
END $$;
DO $$ BEGIN
  UPDATE products SET status='Active' WHERE status NOT IN ('Active','Low Stock','Out of Stock');
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='chk_products_status') THEN
    ALTER TABLE products ADD CONSTRAINT chk_products_status CHECK (status IN ('Active','Low Stock','Out of Stock'));
  END IF;
END $$;
DO $$ BEGIN
  UPDATE subscriptions SET status='Active' WHERE status NOT IN ('Active','Trial','Suspended','Cancelled');
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='chk_subscriptions_status') THEN
    ALTER TABLE subscriptions ADD CONSTRAINT chk_subscriptions_status CHECK (status IN ('Active','Trial','Suspended','Cancelled'));
  END IF;
END $$;

-- SKU must be unique per client (dedupe first, then constrain; data verified clean)
UPDATE products p SET sku = p.sku || '-' || p.id
 WHERE EXISTS (SELECT 1 FROM products p2 WHERE p2.client_id = p.client_id AND p2.sku = p.sku AND p2.id < p.id);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='uq_products_client_sku') THEN
    ALTER TABLE products ADD CONSTRAINT uq_products_client_sku UNIQUE (client_id, sku);
  END IF;
END $$;

-- hot-path indexes
CREATE INDEX IF NOT EXISTS idx_orders_website ON orders(website_id);
CREATE INDEX IF NOT EXISTS idx_order_items_product ON order_items(product_id);
CREATE INDEX IF NOT EXISTS idx_users_session ON users(session_version);`
  }
];

export async function migrate() {
  await db.exec(`CREATE TABLE IF NOT EXISTS migrations (
    id SERIAL PRIMARY KEY,
    name TEXT UNIQUE NOT NULL,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  const applied = new Set((await q('SELECT name FROM migrations')).map(r => r.name));
  const done = [];
  for (const m of MIGRATIONS) {
    if (applied.has(m.name)) continue;
    await db.exec(m.sql);
    await q('INSERT INTO migrations (name) VALUES ($1)', [m.name]);
    done.push(m.name);
  }
  return done;
}

export async function migrationStatus() {
  return q('SELECT name, applied_at FROM migrations ORDER BY id');
}

// ---------- audit / notifications / settings ----------
export async function audit(userId, clientId, action, details, ip) {
  try {
    await q('INSERT INTO audit_logs (user_id, client_id, action, details, ip) VALUES ($1,$2,$3,$4,$5)',
      [userId || null, clientId || null, action, details || '', ip || '']);
  } catch { /* never break the main operation on audit failure */ }
}
export async function notify(userId, title, message) {
  try {
    await q('INSERT INTO notifications (user_id, title, message) VALUES ($1,$2,$3)',
      [userId || null, title, message]);
  } catch {}
}
export async function getSetting(k, d = '') {
  const r = await one('SELECT value FROM settings WHERE key = $1', [k]);
  return r ? r.value : d;
}
export async function setSetting(k, v) {
  await q('INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
    [k, String(v)]);
}

// ---------- maintenance helpers ----------
// API metrics are telemetry: keep 7 days, drop the rest (called at boot + daily).
export async function cleanupMetrics() {
  try {
    await q("DELETE FROM api_metrics WHERE created_at < now() - interval '7 days'");
  } catch { /* never break startup on cleanup failure */ }
}

// Online backup: PGlite consistent snapshot of the whole data directory (tar).
export async function backupDataDir() {
  const blob = await db.dumpDataDir();
  return Buffer.from(await blob.arrayBuffer());
}
