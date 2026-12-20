# VELCOR Deployment

## Strategy overview

VELCOR ships as **two processes** that can run on one machine or split:

| Process | What it is | Ports |
|---|---|---|
| API | Node + Express + PGlite (embedded PostgreSQL) | `3001` (configurable) |
| Client | React SPA — dev: Vite dev server; prod: static files | `5173` dev / 443 prod |

**Recommended production topology (single server):** build the client once
(`npm run build`), then let the API serve the static bundle (`SERVE_CLIENT=1`).
One origin, one process, no CORS, no proxy — the simplest thing that works.

**Split topology (optional):** static files on Nginx/Caddy + API on Node,
same-origin via reverse proxy of `/api` and `/uploads` (see the Nginx block
below). Use this when you want a CDN in front of the SPA.

> **Database:** PGlite is an embedded PostgreSQL — a real SQL engine with a
> single-writer file lock, ideal for one API process per data directory.
> Scale by moving the API to a bigger machine (vertical), or follow the
> PostgreSQL migration path in `docs/PHASE1_REPORT.md` to run against a
> managed PostgreSQL for multi-instance horizontal scaling.

## Local / demo

```bash
npm install && npm --prefix client install
npm run dev            # API :3001 + Vite :5173 (proxied — no CORS needed)
```

Demo credentials are seeded on first boot (development only):
`admin@velcor.com / Admin@123` plus one owner/staff pair per client.

## Production (single server)

```bash
# 1. secrets & config
export NODE_ENV=production
export JWT_SECRET="$(openssl rand -hex 32)"     # REQUIRED — server refuses to boot without it
export SERVE_CLIENT=1                            # API serves client/dist
export DB_PATH=/var/lib/velcor/pg                # put data OUTSIDE the repo
# optional: ADMIN_EMAIL / ADMIN_PASSWORD to provision the first admin on an empty DB

# 2. build
npm install --omit=dev
npm --prefix client install && npm --prefix client run build

# 3. run (systemd unit below, or pm2)
node server/server.js
```

Production boot behaviour (enforced by the server):

- **Fails fast** if `JWT_SECRET` is missing or still the development value.
- **Never seeds demo data** (set `SEED_DEMO=1` explicitly if you really want it).
- On an **empty database** creates one `SUPER_ADMIN` from `ADMIN_EMAIL` /
  `ADMIN_PASSWORD` (or generates a password and prints it once — record it).
- Cookies become `Secure`; CORS defaults to same-origin only.
- Graceful shutdown on SIGTERM/SIGINT (drains connections, closes PGlite).

### systemd unit

```ini
[Unit]
Description=VELCOR API
After=network.target

[Service]
Type=simple
WorkingDirectory=/srv/velcor
EnvironmentFile=/etc/velcor.env          # JWT_SECRET, DB_PATH, ADMIN_* …
ExecStart=/usr/bin/node server/server.js
Restart=on-failure
User=velcor

[Install]
WantedBy=multi-user.target
```

### Nginx (split topology)

```nginx
server {
  listen 443 ssl http2;
  server_name admin.velcor.com;
  # ssl_certificate / ssl_certificate_key ...
  root /srv/velcor/client/dist;

  location /api/     { proxy_pass http://127.0.0.1:3001; proxy_set_header Host $host; }
  location /uploads/ { proxy_pass http://127.0.0.1:3001; }
  location /         { try_files $uri /index.html; }   # SPA history fallback
}
```

## Environment variables

| Var | Default | Purpose |
|---|---|---|
| `PORT` | `3001` | API port |
| `NODE_ENV` | dev | `production` enables Secure cookies, skips seed, requires JWT_SECRET |
| `JWT_SECRET` | dev-only value | **Must** be a unique 32+ char secret in production |
| `DB_PATH` | `server/data/velcor-pg` | PGlite data directory (back it up) |
| `SERVE_CLIENT` | off | Serve `client/dist` from the API (single-origin) |
| `CORS_ORIGIN` | same-origin | Explicit browser origins for cross-origin API use |
| `SESSION_HOURS` | 8 | Default session lifetime; runtime-capped 1–72 (Settings page) |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | — | First-boot admin on an empty database |
| `SEED_DEMO` | off | Opt-in demo seed in production |

A commented template lives at `.env.example` in the repo root.

## Backup & restore runbook

**Online backup (API running)** — snapshots the database to a gzipped tar:

```bash
# via API (SUPER_ADMIN): POST /api/system/backup   → server/backups/velcor-<ts>.tar.gz
# or from a shell:
ADMIN_EMAIL=admin@yourdomain.com ADMIN_PASSWORD=… npm run db:backup
```

**Offline backup (API stopped):**

```bash
npm run db:backup -- --offline
```

**Restore (destructive — API must be stopped):**

```bash
node scripts/restore.mjs server/backups/velcor-2026-12-20T22-04-13-470Z.tar.gz --yes
npm start        # migrations re-run automatically (idempotent)
```

**Verify any time** (safe while running — falls back to a snapshot copy):

```bash
npm run db:verify    # FKs, duplicates, orphans, CHECKs, indexes, migrations
```

Recommended cadence: nightly online backup, off-server copy (object storage),
and a **quarterly restore drill** into a scratch directory.

## Health & monitoring

- `GET /api/health` → `{ ok, db, time, uptime_seconds, migrations }` — wire
  this into uptime checks; `db` pings the database.
- `GET /api/system/metrics` (admin) → per-route latency, 4xx/5xx counts.
- Application errors land in the `error_logs` table (System → Errors page).

## HTTPS

Terminate TLS at Nginx/Caddy (Let's Encrypt) and proxy to the API. The app
sets `Secure` cookies in production and Helmet defaults (HSTS is applied by
Caddy automatically; add `Strict-Transport-Security` in Nginx).

## PostgreSQL migration (optional later)

The schema already uses PostgreSQL. To run against an external/managed
PostgreSQL instead of embedded PGlite:

1. Install `pg`, keep the same query function signatures in `server/db.js`.
2. Point at your server (`DATABASE_URL`), run the same migration files
   (`server/db.js` migrations are plain SQL — portable as-is).
3. Replace the single-writer PGlite handle with a connection pool.
