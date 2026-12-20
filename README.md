# VELCOR — Centralized Admin Management System

A professional, secure, scalable admin platform to manage all VELCOR client websites from one central system — while giving every client their own independent dashboard with strict data separation.

**Design:** Premium black & gold (matches VELCOR brand mock). **Stack:** React (Vite) + Node/Express API + SQLite (dev) / PostgreSQL-ready schema. The API contract maps 1:1 to an ASP.NET Core Web API if you prefer .NET in production (see `docs/ARCHITECTURE.md`).

## Quick start

```bash
npm install
npm --prefix client install
npm run dev          # API :3001 + Web :5173
```

Open the web app → sign in with a demo account below.

## Demo accounts

| Role | Email | Password | Access |
|---|---|---|---|
| VELCOR Super Admin | `admin@velcor.com` | `Admin@123` | Full system control |
| VELCOR Staff | `staff@velcor.com` | `Staff@123` | Restricted (view + suspend) |
| Client Owner (Bakery) | `bakery@velcor.com` | `Client@123` | Own business only |
| Client Owner (Shop) | `shop@velcor.com` | `Client@123` | Own business only |
| Client Staff | `bakerystaff@velcor.com` | `Client@123` | Limited permissions |

Seed data: 12 clients, 12 websites, 48 orders, products, customers, payments, notifications, audit logs.

## Features

**Master Admin:** Dashboard (stats, revenue/visitor charts, client distribution, top websites, recent activity), Clients CRUD + suspend/reactivate + per-client module toggles, Websites, Orders (all clients), Products, Customers, Payments, Analytics, Staff & Roles, Activity Logs, Settings, Support, global search (Ctrl+K), notifications.

**Client Dashboard:** Same interface, scoped to the client's own records only. Modules are configurable per business (e.g. Bakery gets products+orders, Travel gets bookings/customers) — no forced modules.

**Security:** bcrypt hashing, JWT httpOnly sessions (8h), RBAC (4 roles), server-enforced tenant isolation (IDOR-proof), login lockout (5 fails → 15 min), rate limiting, CSRF double-submit, parameterized queries, audit logs, password recovery with hashed tokens, input validation.

## Project structure

```
server/   Express API (auth, RBAC, tenant isolation, CRUD, audit)
client/   React SPA (Vite, react-router, recharts, lucide)
docs/     Architecture, security, deployment, testing guides
velcor.db SQLite database (auto-seeded on first run; gitignored)
```

## Docs

- `docs/ARCHITECTURE.md` — hybrid model, data model, ASP.NET mapping, scaling
- `docs/SECURITY.md` — threat model & controls
- `docs/DEPLOYMENT.md` — production checklist (Postgres, HTTPS, env vars)
- `docs/TESTING.md` — what was tested and how to re-run

## Production notes

Set `JWT_SECRET`, `NODE_ENV=production`, `DB_PATH`, and put the API behind HTTPS (see DEPLOYMENT.md). Swap SQLite for PostgreSQL by replacing `server/db.js` — schema and queries are already Postgres-compatible.
