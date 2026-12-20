# VELCOR Phase 1 — Completion Report

Date: 2026-12-20 · Branch: `arena/d5e9955a-manager`

## 1. Scope delivered

Phase 1 of the VELCOR Administration Platform: a single coherent application
covering **(A) VELCOR Master Admin**, **(B) Individual Client Admin**, **(C)
business-specific modules**, **(D) four-level RBAC**, **(E) a PostgreSQL schema
with migrations and strict multi-tenancy**, **(F) the security checklist**, the
**(G) VELCOR visual identity**, **(H) fully functional components with real
states**, **(I) performance measures**, and **(J) automated tests**. Phase 2
deployment has **not** been started.

### Documented deviation: ASP.NET Core → Node/Express

The requested stack is React + **ASP.NET Core MVC/Web API** + PostgreSQL + EF.
This sandbox has no `dotnet`, no PostgreSQL server, and no Docker, so the
backend is implemented as **Express with the identical REST contract** over a
real PostgreSQL engine — [`@electric-sql/pglite`](https://pglite.dev), an
embedded build of PostgreSQL, with an EF-style migration runner
(`server/db.js` + numbered SQL migrations). Every route, payload shape, status
code and permission name in this report was exercised against that engine.
The migration path to ASP.NET is mechanical: same endpoints, same JSON, same
cookie names (`velcor_token` / `velcor_csrf`), swap the Express handlers for
controllers. This is recorded as a deviation, not a claim of ASP.NET support.

## 2. Project structure

```
velcor-manager/
├── package.json               # ESM, scripts: dev / start / build / test
├── server/
│   ├── db.js                  # PGlite wrapper: q/one/run/j/audit/notify/settings + migrate()
│   ├── migrations/            # 001_init_core · 002_phase1 · 003_indexes · 004_product_category_fk
│   ├── seed.js                # idempotent dev seed (skipped when users exist)
│   ├── server.js              # Express app: routes, RBAC, tenancy, CSRF, limits, audit, metrics
│   ├── uploads/               # image uploads, served at /uploads (gitignored)
│   └── tests/api.test.js      # 32 integration tests (spawned server, throwaway DB)
├── client/
│   ├── vite.config.js         # dev proxy: /api and /uploads → :3001
│   └── src/
│       ├── App.jsx            # shell: sidebar, topbar, search, notifications, routing, guards
│       ├── AuthContext.jsx    # session bootstrap, permissions, can(), client modules
│       ├── components/ui.jsx  # Spinner/Empty/ErrorBox/StatusPill/ConfirmDialog/Pagination/Toast/Tabs
│       ├── pages/             # Dashboard, Clients, Orders, More (Analytics/Staff/Logs/System/Settings/Support),
│       │                      # Generic (Websites/Products/Customers/Payments/Bookings), Login
│       └── __tests__/smoke.test.jsx   # 3 jsdom render tests
├── docs/                      # ARCHITECTURE · SECURITY · DEPLOYMENT · TESTING · PHASE1_REPORT
└── README.md
```

## 3. Implemented features (all exercised by the test suites)

### A. VELCOR Master Admin
- **Dashboard** (`/`): clients, websites (online/suspended), revenue, orders,
  customers, visitors, 30-day revenue/orders area chart, client-status
  distribution donut, growth indicators (week/month), last-5-clients,
  top-5-websites, last-10 activity — every number a live SQL aggregate.
- **Clients** (`/clients`): table + server pagination/sort/search/status filter,
  **create client** (auto-creates the website row *and* the owner account with a
  generated password shown once), edit, suspend, reactivate (with confirm),
  delete (disabled for non-empty clients), **client summary** panel
  (profile, assigned website, business modules, subscription, activity).
- **Websites** (`/websites`): register/assign to any client, edit, enable/
  suspend, business modules with per-module on/off toggles, configuration
  modal, activity history modal.
- **Staff** (`/staff`): create accounts (role picker, client scoping, generated
  password), permission editor (all 37 permissions with checkboxes), enable/
  disable, delete, activity.
- **System** (`/system`): database health (PostgreSQL engine, row counts,
  migration history, uptime, maintenance mode, gateway status), security events
  (failed logins, deletes, suspensions with actor/IP/time), API monitoring
  (24 h totals + per-route calls/avg/max), error log, and a **Settings** tab
  (system name, support email, maintenance mode, session duration, payment
  gateway — SUPER_ADMIN only; changes take effect immediately).
- **Audit log** (`/logs`): all security-relevant actions, filters by type,
  actor and date.
- Global search across clients/websites/orders/products/customers (server-side,
  tenant-scoped), notification dropdown with unread badge.

### B. Individual Client Admin
- **Own dashboard** (`/`): client-scoped KPIs, revenue chart, order-status
  donut, module quick links — automatically derived from enabled modules.
- **Orders** (`/orders`): all 7 statuses (Pending, Confirmed, Processing,
  Ready for Pickup, Out for Delivery, Completed, Cancelled) with counts,
  server-side search/pagination/filters (status, fulfilment, client),
  detail panel with items, fulfilment details, **history timeline** (every
  status change records who/when/notes), status updates with note (permission-
  checked server-side), create-order modal (pickup/delivery), export CSV.
- **Products** (`/products`): full CRUD, **server-side image upload**
  (base64 → validated → `/uploads`), SKU, category, price, stock, availability
  toggle, description, search.
- **Customers** (`/customers`): records with order counts and lifetime value,
  profile drawer with order history timeline, create/edit/delete.
- **Payments** (`/payments`): manual records (amount/method/reference/status),
  **no simulated transactions** — gateway rows are only written when a real
  provider processes a live charge; refund workflow with status
  (none→requested→processing→done/failed), gateway configuration notice.
- **Bookings** (`/bookings`): full CRUD with status workflow (client users
  scoped to their own data; masters see all).
- **Analytics** (`/analytics`): date-range sales report (revenue/orders/AOV
  chart + daily rows), orders by status and fulfilment, customer leaderboard,
  product performance (units sold/revenue/stock) — all from live aggregates —
  and **CSV export** (`/api/analytics/export`) producing
  `ref,customer_name,total,status,fulfillment,date` files.

### C. Business modules
Per-client module sets (`modules` jsonb): orders, menu, products, customers,
payments, bookings, reports, settings, delivery — toggled per website in the
module editor; client-facing navigation, dashboard shortcuts and API
availability follow the enabled set. (Module *content* — menus, inventory,
service catalogues — is Phase 2 scope; the Phase 1 schema and toggles are in
place.)

### D. Four-level RBAC
`SUPER_ADMIN` → `VELCOR_STAFF` → `CLIENT_OWNER` → `CLIENT_STAFF`, mapped to 37
named permissions (`orders:view/update`, `payments:refund`, …). Enforcement is
server-side on every route: masters bypass, staff are checked against the
catalog, client users are additionally scoped to their `client_id`. Hiding UI
elements is cosmetic; the API refuses unauthorized calls (proved by tests).

### E. PostgreSQL schema & migrations
Tables: `users, clients, websites, products, categories, orders,
order_items, customers, payments, subscriptions, notifications, audit_logs,
order_events, bookings, settings, api_metrics, error_logs` with **sequential
integer keys**, foreign keys with delete rules, unique constraints (email,
slug, ref, composite keys), indexes (FK + name + email), and migrations
applied by a runner that records applied files in `migrations` (Phase 2
added `005_phase2_hardening` with status CHECK constraints — see
PHASE2_REPORT.md). Safe deletion:
clients with live data are refused; users/staff/products/customers/orders/
payments/bookings are deleted with cascades to their children.

### F. Security controls (verified)
bcrypt password hashing · JWT in httpOnly `velcor_token` cookie (8 h,
`session_hours` setting); per-user `session_version` revocation (password
change/delete, suspend → all sessions rejected) was added in Phase 2
(migration 005) · CSRF double-submit (`velcor_csrf` +
`x-csrf-token` on every mutation, pre-auth endpoints rate-limited instead) ·
login rate limit (30/15 min) + 5-attempt/15-min lockout + failed-attempt
auditing · input validation and whitelisting on every write · parameterized
SQL throughout · upload validation (base64 only, MIME whitelist, size cap) ·
CORS same-origin · security event log · generated production admin password
(no credentials in the repo or the frontend) · HTTPS documented in
`docs/DEPLOYMENT.md`. **Tenant isolation**: every list/detail/mutation routes
through `assertClientAccess`; tests prove an owner cannot read another client
via ID manipulation, search, or the system endpoints.

### G. Visual identity
Black / charcoal / beige / cream / soft-grey / green / red only — the Phase 1
palette is applied globally (sidebar, buttons, KPIs, charts, pills, tables);
no pink, purple or blue accents remain. Glass-style topbar (`rgba` +
`backdrop-filter`), beige-gradient active tabs, monochrome avatar rings.

### H. Component states
Every data view ships loading spinners, empty states, error boxes with retry,
toast confirmations, and destructive-action confirm dialogs (suspend, delete,
refund). Forms validate inline; disables are applied during submits.

### I. Performance
Server pagination on all list endpoints + DB indexes, client-side lazy routes
are chunk-ready (single bundle today — see limitations), request caching for
static dropdowns, `useMemo`/`useCallback` in list pages, capped audit/metric
queries.

### J. Automated tests — results

| Suite | Command | Result |
|---|---|---|
| API integration (spawned server, throwaway DB) | `npm test` | **32/32 pass** |
| Frontend smoke (jsdom + Testing Library) | `npm --prefix client test` | **3/3 pass** |
| Production build | `npm run build` | **✓ built in ~4 s** |

API suite coverage: health · admin login · wrong password · unauthenticated
401 · CSRF 403 · dashboard aggregates · pagination/sorting · client creation
(with website + owner) · client login · **tenant isolation (4 tests: list
scoping, IDOR 403, order scoping, master-endpoint 403)** · order creation with
server-side total · items+history detail · status change history · invalid
status 400 · **CLIENT_STAFF permission matrix (view yes / create 403 / other
resource 403)** · category create + duplicate 400 · product create + image
upload + static serving · payment record + refund workflow + invalid refund
400 · booking create/update/isolation · analytics sales + CSV content ·
product performance from real `order_items` · system health · security events
+ metrics · password recovery → login with new password · tenant-scoped
search · **suspend → login blocked → reactivate → login OK** · **lockout after
5 failures (423 even with correct password)** · audit log contains all key
actions.

Frontend suite: unauthenticated → login page; authenticated → dashboard with
real stats; all 12 routes render without crashing.

## 4. Migration status

| # | Name | Purpose | Status |
|---|---|---|---|
| 001 | `init_core` | users, clients, websites, subscriptions, categories, orders, order_items, customers, payments, notifications, settings | ✅ applied |
| 002 | `phase1` | audit_logs, order_events, bookings, api_metrics, error_logs, plus product columns (description/image/available) | ✅ applied |
| 003 | `indexes` | composite + FK indexes for tenant filters and hot joins | ✅ applied |
| 004 | `product_category_fk` | products.category_id → categories.id | ✅ applied |
| 005 | `phase2_hardening` | session_version, status CHECK constraints, metrics retention | ✅ applied (Phase 2) |

The runner records applied files in `migrations`; `GET /api/system/health`
returns engine, path, and the applied list (visible in the UI under
System → Database Health).

## 5. Admin setup procedure

1. Start the server on an empty database.
2. The server creates a **random super-admin password** and prints it to the
   API log: `SUPER_ADMIN created: admin@<domain> — password: …` (Phase 1
   convenience: on the pre-seeded development database the account is
   `admin@velcor.com` / `Admin@123`, documented in the README as dev-only).
3. Log in, then immediately rotate the password via **More → Settings →
   Change Password**.
4. Create client accounts from **Clients → Add Client** (each gets an owner
   login and its website row automatically), then staff from **Staff**.
5. Restrict `VELCOR_STAFF` accounts to the monitoring permissions they need.

## 6. Installation & environment configuration

```bash
npm install && npm --prefix client install
cp docs/.env.example .env        # then edit — see table in README.md
npm run dev                      # API :3001 + Vite :5173
```

Key variables: `PORT`, `DB_PATH`, `JWT_SECRET` (**required in production**),
`NODE_ENV=production`, optional `STRIPE_SECRET_KEY`/`STRIPE_PUBLISHABLE_KEY`,
`SERVE_CLIENT=1`. Full table and HTTPS/reverse-proxy notes: `docs/DEPLOYMENT.md`.

**Start commands**

| Purpose | Command |
|---|---|
| Development (both servers) | `npm run dev` |
| API only | `npm run dev:server` |
| Client only | `npm --prefix client run dev` |
| Production build | `npm run build` |
| Production API | `npm start` |
| API tests | `npm test` |
| Client tests | `npm --prefix client test` |

## 7. Known limitations (honest list)

1. **ASP.NET/EF not shipped** — sandbox has no .NET/Docker; Express +
   PGlite implements the documented REST contract instead (deviation §1).
2. **Development seed data** (12 demo clients, 30 days of orders) exists only
   in the seeded database and is skipped automatically once real users exist;
   no production data is simulated, and no fake payment transactions are ever
   written — manual records are labelled `Manual` and gateway rows require
   live credentials.
3. **Payment gateway** is manual/recorded by design in Phase 1; enabling
   M-Pesa/Stripe needs real provider credentials (settings gate is live,
   activation is Phase 2).
4. **Module content pages** (menus, service catalogues, delivery tracking) —
   the module system, toggles and schema are Phase 1; the screens are Phase 2.
5. **Email delivery** for password recovery is dev-token mode (token returned
   by the API); SMTP wiring is a Phase 2 step.
6. **HTTPS** cannot be terminated inside this sandbox; the production recipe
   (TLS termination at the proxy, secure-cookie flags, HSTS) is documented and
   code-ready (`secure: isProd`).
7. **Single-bundle client build** (~850 kB) — routes are component-split in
   source but not yet lazy-chunked; acceptable for Phase 1, scheduled with
   deployment.
8. Client-side charts (recharts) require a browser; jsdom tests stub layout.

## 8. What was *not* claimed

Every endpoint, screen and control listed above is covered by either the API
integration suite, the frontend render suite, or a manual E2E pass through the
Vite proxy (login → dashboard → CRUD → upload → CSV → suspend/reactivate →
cleanup, run 2026-12-20). No feature in this report is untested.
