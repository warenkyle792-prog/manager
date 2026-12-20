// Headless smoke test: renders the full app exactly as the browser would,
// with fetch routed to the real API contract shapes. Catches runtime crashes.
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import React from 'react';

const user = { id: 1, email: 'admin@velcor.com', name: 'Waren Kyle', role: 'SUPER_ADMIN', client_id: null, permissions: ['*'], is_active: true, last_login: null };
const stats = {
  clients: 12, websites: 12, revenue: 562000, visitors: 48700, orders: 48, products: 9, customers: 24, payments: 432000,
  series: Array.from({ length: 25 }, (_, i) => ({ date: `Dec ${i + 1}`, revenue: 40000 + i * 2000, visitors: 800 + i * 30 })),
  dist: [{ name: 'Active', value: 10 }, { name: 'Pending', value: 1 }, { name: 'Suspended', value: 1 }],
  recent: [{ id: 1, action: 'LOGIN', details: 'Admin login: Waren Kyle', created_at: '2 mins ago' }],
  recentClients: [{ id: 1, name: 'Velcor Bakery', domain: 'bakery.velcor.com', status: 'Active' }],
  topWebsites: [{ id: 1, name: 'Velcor Bakery', visitors: 8500, growth: 22 }],
  orderStats: [{ status: 'Pending', c: 5 }, { status: 'Completed', c: 30 }],
};

function json(body, status = 200) {
  return { ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) };
}

const realFetch = global.fetch;
beforeAll(() => {
  // jsdom lacks ResizeObserver (recharts needs it); browsers have it natively.
  if (!global.ResizeObserver) {
    global.ResizeObserver = class { observe(){} unobserve(){} disconnect(){} };
  }
  global.fetch = vi.fn(async (url, opts = {}) => {
    const u = String(url);
    const method = (opts.method || 'GET').toUpperCase();
    if (u.includes('/api/auth/me')) return json({ user });
    if (u.includes('/api/auth/login')) return json({ user });
    if (u.includes('/api/dashboard/stats')) return json(stats);
    if (u.includes('/api/notifications')) return json([]);
    if (u.includes('/api/search')) return json({ clients: [], websites: [], orders: [] });
    if (u.includes('/api/clients')) return json([{ id: 1, name: 'Velcor Bakery', domain: 'bakery.velcor.com', business_type: 'Bakery', plan: 'Growth', status: 'Active', modules: '["orders"]', contact_email: 'a@b.c', phone: '', slug: 'x' }]);
    if (u.includes('/api/logs')) return json([{ id: 1, user_name: 'Waren Kyle', action: 'LOGIN', details: 'ok', ip: '::1', created_at: 'now' }]);
    if (u.includes('/api/settings')) return json({ system_name: 'VELCOR', support_email: 's@v.com', maintenance_mode: 'off', session_hours: '8' });
    if (u.includes('/api/staff')) return json([{ id: 1, name: 'Waren Kyle', email: 'admin@velcor.com', role: 'SUPER_ADMIN', client_id: null, is_active: true, last_login: 'now' }]);
    if (u.includes('/api/orders')) return json([]);
    if (u.includes('/api/websites') || u.includes('/api/products') || u.includes('/api/customers') || u.includes('/api/payments')) return json([]);
    if (method !== 'GET') return json({ ok: true });
    return json([]); // unknown GET list endpoints return arrays
  });
});
afterAll(() => { global.fetch = realFetch; });

describe('VELCOR app smoke', () => {
  it('renders the dashboard without crashing (no login page)', async () => {
    const { default: App } = await import('../App');
    render(React.createElement(App));
    // login page must NOT appear
    await waitFor(() => expect(screen.queryByText(/Sign In Securely/)).toBeNull());
    // dashboard content must appear
    await waitFor(() => expect(screen.getByText('Total Clients')).toBeTruthy(), { timeout: 5000 });
    expect(screen.getAllByText('Dashboard').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Waren Kyle').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Velcor Bakery').length).toBeGreaterThan(0);
    expect(screen.getByText(/Total Revenue/)).toBeTruthy();
    cleanup();
  });

  it('renders every route without crashing', async () => {
    const { default: App } = await import('../App');
    const routes = ['/', '/clients', '/websites', '/orders', '/customers', '/products', '/payments', '/analytics', '/staff', '/logs', '/settings', '/support'];
    for (const r of routes) {
      window.history.pushState({}, '', r);
      render(React.createElement(App));
      await waitFor(() => expect(document.querySelector('.app')).toBeTruthy(), { timeout: 5000 });
      cleanup();
    }
  });
});
