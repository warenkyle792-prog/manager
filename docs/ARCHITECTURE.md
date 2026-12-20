# VELCOR Architecture

## 1. Hybrid model

```
┌─────────────────────────────────────────────────────────┐
│                    VELCOR Admin SPA (React)              │
│   Master Dashboard          Client Dashboard (scoped)    │
└──────────────┬──────────────────────┬────────────────────┘
               │  HTTPS + JWT cookie  │
┌──────────────▼──────────────────────▼────────────────────┐
│              VELCOR Admin API (Express)                   │
│  Auth · RBAC · Tenant isolation · Audit · Rate limits     │
└──────────────┬────────────────────────────────────────────┘
               │  Parameterized queries
┌──────────────▼────────────────────────────────────────────┐
│   Database (PostgreSQL via @electric-sql/pglite)           │
│   clients · users · websites · orders · order_items       │
│   products · categories · customers · payments · bookings │
│   staff · subscriptions · notifications · activity_logs   │
│   api_metrics · security_events · error_logs · settings   │
└────────────────────────────────────────────────────────────┘
               ▲
               │  Public client websites call the same API
               │  with scoped API keys / JWTs (future)
```

- **Master Admin** sees all tenants (`client_id = NULL` scope).
- **Client users** are hard-scoped: every query is filtered by `users.client_id` on the server. The client never sends a trusted `client_id` — the server derives it from the session. Changing an ID in the URL returns `403 Access denied` (verified in TESTING.md).
- **Adding a client** = one `POST /api/clients` → creates client + website + owner account automatically. No rebuild needed.

## 2. Roles

| Role | Scope | Can |
|---|---|---|
| `SUPER_ADMIN` | All | Everything incl. create/delete clients, settings |
| `VELCOR_STAFF` | All (read) | View, suspend/reactivate clients |
| `CLIENT_OWNER` | Own client | Full control of own business + staff |
| `CLIENT_STAFF` | Own client | Permission-gated (e.g. `orders:view`) |

## 3. Data model (PostgreSQL — applied by migrations 001–005)

- `clients(id, name, slug UNIQUE, domain, business_type, plan, status, modules JSONB, contact_email, phone)`
- `users(id, email UNIQUE, password_hash, name, role, client_id FK, permissions JSONB, is_active, failed_attempts, locked_until, reset_token_hash, reset_expires)`
- `websites(id, client_id FK, name, domain, status, visitors, revenue, growth)`
- `orders(id, client_id FK, website_id FK, ref UNIQUE, customer_name, customer_email, items JSONB, total, status)`
- `products / customers / payments` — all with `client_id FK`
- `order_events(id, order_id, from_status, to_status, note, user_id)` — immutable order history
- `staff` (role/permissions assignment), `subscriptions`, `bookings`
- `activity_logs(id, user_id, client_id, action, details, ip, created_at)` — the audit trail
- `api_metrics / security_events / error_logs` — System page data
- `notifications / business_settings`

Every business table carries `client_id` and every query is tenant-filtered.
Indexes on `client_id`, FKs, `users.email`, `orders.ref` and hot search columns
are created by migration `003_indexes`.

## 4. API surface

```
POST /api/auth/login | logout | forgot | reset | change-password
GET  /api/auth/me
GET  /api/dashboard/stats          (scoped aggregates + chart series)
GET/POST/PUT/DELETE /api/clients   (+ /suspend, /reactivate)
GET/POST/PUT/DELETE /api/websites
GET/POST/PUT /api/orders           (+ /:id/status)
GET/POST/PUT/DELETE /api/products
GET/POST/PUT/DELETE /api/customers
GET/POST /api/payments
GET/POST/PUT/DELETE /api/staff
GET  /api/logs | /api/notifications | /api/settings | /api/search
GET  /api/categories (+ POST/PUT/DELETE) | /api/bookings (+ CRUD)
POST /api/upload                        (image → /uploads/…)
GET  /api/analytics/sales|orders|customers|products (+ ?format=csv export)
GET  /api/system/health|security|metrics|errors   (masters only)
GET  /api/orders/:id  (items + history) | PUT /api/orders/:id/status
PUT  /api/payments/:id/refund  |  GET /api/websites/:id/activity
GET  /api/{websites,bookings,products,payments,staff}/:id   (tenant-scoped)
POST /api/system/backup   GET /api/system/backups           (masters only)
GET  /api/dashboard/stats?days=7|30|90
GET  /api/{products,customers,payments}?format=page&page&limit → {rows,total}
PUT  /api/settings  (maintenance_mode, session_hours 1–72, support_email)
```

Permission suffixes on list/detail routes: `orders:view`, `products:view`,
`customers:view`, `payments:view`, `bookings:view`, `websites:view` — checked
server-side for every non-bypass role.

**Phase 2 additions:** per-user `session_version` (migration 005) revokes all
JWTs on password change/reset/suspend/delete; status CHECK constraints on
tenant tables; `error_logs`/`api_metrics` retention cleanup; maintenance mode
(503 for non-masters, 10 s cache invalidated by settings writes); online
backup (`dumpDataDir` → gzip tar); graceful SIGTERM shutdown; production
boot guards (JWT_SECRET fail-fast, no demo seed, one-time admin).

## 5. ASP.NET Core mapping (if you standardize on .NET)

The same contract ports directly: React SPA → ASP.NET Core Web API (controllers + EF Core + PostgreSQL), JWT bearer auth, `[Authorize(Roles=...)]`, global query filters for tenant isolation (`HasQueryFilter(c => c.ClientId == currentClientId)`), `BCrypt.Net` hashing, audit via middleware. The React client only changes its `api()` base URL — no UI rewrite. This repo ships the Node implementation because the sandbox has no .NET runtime; the architecture, roles, and security model are identical.

## 6. Scaling

- Stateless API → horizontal scaling behind a load balancer.
- Postgres: connection pooling (PgBouncer), read replicas for analytics.
- Redis for rate-limit/session stores at scale.
- Object storage for website assets; CDN for public sites.
