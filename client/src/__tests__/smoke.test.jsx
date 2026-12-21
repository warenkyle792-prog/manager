// Headless smoke tests: render the full app exactly as the browser would,
// with fetch routed to the real API contract shapes. Catches runtime crashes.
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import React from 'react';

const user = { id: 1, email: 'admin@velcor.com', name: 'Waren Kyle', role: 'SUPER_ADMIN', client_id: null, permissions: ['*'], is_active: true, last_login: null };
const stats = {
  clients: 12, websites: 12, websitesOnline: 12, websitesSuspended: 0, revenue: 562000, visitors: 48700, orders: 48, products: 9, customers: 24, payments: 432000,
  series: Array.from({ length: 30 }, (_, i) => ({ date: `Dec ${i + 1}`, revenue: 40000 + i * 2000, orders: 3 + (i % 7) })),
  dist: [{ name: 'Active', value: 10 }, { name: 'Pending', value: 1 }, { name: 'Suspended', value: 1 }],
  recent: [{ id: 1, action: 'LOGIN', details: 'Admin login: Waren Kyle', created_at: '2 mins ago' }],
  recentClients: [{ id: 1, name: 'Velcor Bakery', domain: 'bakery.velcor.com', status: 'Active' }],
  topWebsites: [{ id: 1, name: 'Velcor Bakery', visitors: 8500, growth: 22 }],
  orderStats: [{ status: 'Pending', c: 5 }, { status: 'Completed', c: 30 }],
  growth: { week: 1, month: 11 },
  health: { db: 'ok', uptime_hours: 1.2, migrations: 4, api_avg_ms: 15 },
};

let AUTH_MODE = 'in'; // 'in' = logged in, 'out' = logged out

function json(body, status = 200) {
  return { ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) };
}
function unauthorized() { return { ok: false, status: 401, json: async () => ({ error: 'Not authenticated' }), text: async () => '{"error":"Not authenticated"}' }; }

const realFetch = global.fetch;
beforeAll(() => {
  if (!global.ResizeObserver) global.ResizeObserver = class { observe(){} unobserve(){} disconnect(){} };
  global.fetch = vi.fn(async (url, opts = {}) => {
    const u = String(url);
    const method = (opts.method || 'GET').toUpperCase();
    if (u.includes('/api/auth/me')) return AUTH_MODE === 'in' ? json({ user }) : unauthorized();
    if (u.includes('/api/auth/login')) return (AUTH_MODE === 'in' || AUTH_MODE === 'auto') ? json({ user }) : unauthorized();
    if (u.includes('/api/dashboard/stats')) return json(stats);
    if (u.includes('/api/notifications')) return json([]);
    if (u.includes('/api/search')) return json({ clients: [], websites: [], orders: [], products: [], customers: [] });
    if (u.includes('/api/roles')) return json({ roles: [{ role: 'SUPER_ADMIN', label: 'Super', client: false }, { role: 'VELCOR_STAFF', label: 'Staff', client: false }, { role: 'CLIENT_OWNER', label: 'Owner', client: true }, { role: 'CLIENT_STAFF', label: 'Client Staff', client: true }], permissions: ['orders:view','orders:update'], order_statuses: ['Pending','Completed'] });
    if (u.includes('/api/system/health')) return json({ db: 'ok', engine: 'PostgreSQL', path: '/tmp', uptime_seconds: 10, migrations: [{ name: '001', applied_at: 'now' }], counts: { clients: 12 }, maintenance_mode: 'off', payment_gateway: 'disabled' });
    if (u.includes('/api/system/security')) return json([]);
    if (u.includes('/api/system/metrics')) return json({ byRoute: [], totals: { calls: 0, avg_ms: 0, errors4xx: 0, errors5xx: 0 } });
    if (u.includes('/api/system/errors')) return json([]);
    if (u.includes('/api/analytics/sales')) return json({ rows: [{ date: 'Dec 1', revenue: 1000, orders: 3 }], totals: { revenue: 1000, orders: 3, avg_order: 333 } });
    if (u.includes('/api/analytics/orders')) return json({ byStatus: [{ status: 'Pending', count: 2 }], byFulfillment: [{ fulfillment: 'pickup', count: 2 }] });
    if (u.includes('/api/analytics/customers')) return json([{ name: 'A', email: 'a@b.c', real_orders: 1, lifetime: 500 }]);
    if (u.includes('/api/analytics/products')) return json([{ name: 'P', sku: 'S1', stock: 5, price: 100, sold: 2, revenue: 200, available: true }]);
    if (u.includes('/api/orders?') || u.endsWith('/api/orders')) return json({ rows: [{ id: 1, ref: 'EVT-7001', customer_name: 'Test', total: 100, status: 'Pending', fulfillment: 'pickup', items_count: 2, created_at: '2026-12-20 10:00', client_name: 'Velcor Bakery' }], total: 1, page: 1, limit: 25 });
    if (u.includes('format=page')) {
      if (u.includes('/api/products')) return json({ rows: [{ id: 1, name: 'Sourdough Loaf', sku: 'SL-01', price: 8.5, stock: 24, category: 'Breads', available: true }], total: 1, page: 1, limit: 50 });
      if (u.includes('/api/customers')) return json({ rows: [{ id: 1, name: 'Jane Wanjiku', email: 'jane@example.com', phone: '0700000001' }], total: 1, page: 1, limit: 50 });
      if (u.includes('/api/payments')) return json({ rows: [{ id: 1, order_id: 1, amount: 8.5, method: 'M-Pesa', status: 'Paid', transaction_ref: 'MP123' }], total: 1, page: 1, limit: 50 });
      if (u.includes('/api/orders')) return json({ rows: [{ id: 1, ref: 'EVT-7001', customer_name: 'Test', total: 100, status: 'Pending' }], total: 1, page: 1, limit: 100 });
      return json({ rows: [{ id: 1, name: 'Velcor Bakery', domain: 'bakery.velcor.com', business_type: 'Bakery', plan: 'Growth', status: 'Active', modules: ['orders','products'], contact_email: 'a@b.c', phone: '', slug: 'bakery' }], total: 1, page: 1, limit: 10 });
    }
    if (method !== 'GET') return json({ ok: true });
    // unknown GET list endpoints → arrays
    return json([]);
  });
});
afterAll(() => { global.fetch = realFetch; });

async function renderApp() {
  const { default: App } = await import('../App');
  render(React.createElement(App));
}

describe('VELCOR app smoke', () => {
  it('shows the login page when unauthenticated', async () => {
    AUTH_MODE = 'out';
    window.history.pushState({}, '', '/');
    await renderApp();
    await waitFor(() => expect(screen.getByText('Sign In Securely')).toBeTruthy(), { timeout: 5000 });
    expect(screen.getByText(/Email address/)).toBeTruthy();
    cleanup();
  });

  it('opens straight at the dashboard with no login page (silent dev sign-in)', async () => {
    AUTH_MODE = 'auto'; // no session yet, credentials accepted — login screen must never appear
    window.history.pushState({}, '', '/');
    await renderApp();
    await waitFor(() => expect(screen.getByText('Total Clients')).toBeTruthy(), { timeout: 5000 });
    expect(screen.queryByText('Sign In Securely')).toBeNull();
    cleanup();
  });

  it('renders the dashboard after authentication (no crash)', async () => {
    AUTH_MODE = 'in';
    window.history.pushState({}, '', '/');
    await renderApp();
    await waitFor(() => expect(screen.getByText('Total Clients')).toBeTruthy(), { timeout: 5000 });
    expect(screen.getAllByText('Dashboard').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Waren Kyle').length).toBeGreaterThan(0);
    expect(screen.getByText(/Total Revenue/)).toBeTruthy();
    cleanup();
  });

  it('renders every route without crashing', async () => {
    AUTH_MODE = 'in';
    const routes = ['/', '/clients', '/websites', '/orders', '/customers', '/products', '/payments', '/bookings', '/analytics', '/staff', '/logs', '/settings', '/system', '/support'];
    for (const r of routes) {
      window.history.pushState({}, '', r);
      await renderApp();
      await waitFor(() => expect(document.querySelector('.app')).toBeTruthy(), { timeout: 5000 });
      cleanup();
    }
  });
});
