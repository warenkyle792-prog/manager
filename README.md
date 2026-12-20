# VELCOR Administration Platform

Modern multi-tenant administration platform: master client management, per-client
back-office, RBAC, audit trail, real analytics — React + REST + PostgreSQL.

**Stack:** React 18 (Vite) · Express REST API · PostgreSQL via
[`@electric-sql/pglite`](https://pglite.dev) (embedded Postgres, real SQL) ·
JWT sessions + httpOnly cookies · bcrypt · CSRF double-submit.

> The reference target architecture is **ASP.NET Core MVC + Web API** (see
> `docs/ARCHITECTURE.md`). This environment has no .NET SDK, PostgreSQL server,
> or Docker, so Phase 1 ships the same REST contract on Node with PGlite — an
> embedded build of PostgreSQL itself, with a real multi-step migration runner.
> The swap-over path is documented in `docs/PHASE1_REPORT.md`.

## Quick start

```bash
npm install            # root: API + PGlite
npm --prefix client install

npm run dev            # API on :3001 + Vite on :5173 (proxied, no CORS needed)
# or separately:
npm run dev:server
npm --prefix client run dev
```

Open **http://localhost:5173** — first boot creates the PostgreSQL database,
applies all migrations and (on an empty DB) loads the development seed.

### Production build

```bash
npm run build          # client production build → client/dist
npm start              # API on :3001 (set SERVE_CLIENT=1 to serve client/dist)
```

## Environment variables (`.env`, see `docs/DEPLOYMENT.md`)

| Variable | Purpose |
|---|---|
| `PORT` | API port (default `3001`) |
| `DB_PATH` | PostgreSQL data directory (default `server/data/velcor-pg`) |
| `JWT_SECRET` | Session signing secret — **must** be set in production (≥ 32 chars) |
| `NODE_ENV` | `production` enables secure cookies, static serving, live Stripe keys |
| `STRIPE_SECRET_KEY` / `STRIPE_PUBLISHABLE_KEY` | Optional live gateway credentials |
| `SERVE_CLIENT` | `1` to serve `client/dist` from the API process |
| `RATE_LIMIT_*` | See `docs/DEPLOYMENT.md` |

Never commit `.env`. No secrets ship in the frontend bundle — it only talks to
`/api` and reads server-issued cookies.

## Tests

```bash
npm test                          # 32 API integration tests (spawned server, fresh DB)
npm --prefix client test          # frontend component smoke tests (jsdom)
# or: cd client && npx vitest run --environment jsdom
```

## Seeded development accounts (local only)

| Role | Email | Password |
|---|---|---|
| Super admin | `admin@velcor.com` | `Admin@123` |
| Master staff (read-only monitoring) | `staff@velcor.com` | `Staff@123` |
| Client owner (example) | `bakery@velcor.com` | `Client@123` |
| Client staff (limited) | `bakerystaff@velcor.com` | `Client@123` |

Production: **no seeded accounts** — the server generates a random admin
password on first boot and prints it to the API log; every other account is
created through the UI.

## Repository layout

```
server/            Express REST API
  db.js            PGlite wrapper + migration runner (migrations 001–004)
  migrations/      SQL: 001_init_core, 002_phase1, 003_indexes, 004_product_category_fk
  seed.js          Idempotent development seed (skipped when users exist)
  server.js        Routes, RBAC, tenancy, CSRF, rate limits, audit, metrics
  uploads/         Uploaded images (served at /uploads, gitignored)
  tests/           node:test integration suite
client/            React SPA
  src/App.jsx      Shell: sidebar, top bar, search, notifications, routing
  src/pages/       Dashboard, Clients, Orders, More, Generic, Login
  src/components/  Shared UI (buttons, tables, dialogs, toasts, …)
  src/__tests__/   Vitest smoke tests
docs/              ARCHITECTURE · SECURITY · DEPLOYMENT · TESTING · PHASE1_REPORT
```

## Documentation

- `docs/PHASE1_REPORT.md` — Phase 1 completion report (features, migrations, tests, limitations)
- `docs/ARCHITECTURE.md` — system architecture & REST contract
- `docs/SECURITY.md` — threat model and implemented controls
- `docs/DEPLOYMENT.md` — production setup and HTTPS
- `docs/TESTING.md` — test strategy and commands
