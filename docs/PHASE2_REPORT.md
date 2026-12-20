# VELCOR Phase 2 — Delivery Report

Date: 2026-12-20 · Branch: `arena/d5e9955a-manager` · Base: Phase 1 (`e8341b2`)

## 1. Summary

Phase 2 hardened VELCOR from "feature-complete demo" to "production-minded
platform": security fixes found by an adversarial test suite, production
configuration guards, operational tooling (backup/restore/verify), API
pagination, a complete client-staff permission model in the UI, and a fully
black/beige responsive interface. All automated checks pass: **64 API/security/
acceptance tests + 3 frontend smoke tests + production build**.

## 2. Acceptance checklist (the 12 required checks)

| # | Check | Status | Evidence |
|---|---|---|---|
| 1 | Super Admin logs in | ✅ | `acceptance.test.js` AC1; login route + `/api/dashboard/stats` |
| 2 | Register/manage clients (CRUD + persistence) | ✅ | AC2 — create→website+owner+subscription cascade, edit, suspend (login blocked), reactivate, delete (cascade), all re-read from DB |
| 3 | Client dashboards with real metrics | ✅ | AC3 — `days=7/30/90` series lengths, tenant-scoped (`clients=1`), revenue from real orders. **Bug fixed:** owner/staff dashboards 500'd in Phase 1 (`recentClients` used a non-existent `client_id` column on `clients`) |
| 4 | Cross-tenant access denied | ✅ | AC4 spot-checks + full matrix in `security.test.js` (18 tests: reads, writes, lists, master endpoints) |
| 5 | Client staff permissions | ✅ | AC5 — bakerystaff: orders view/update ✅, customers/payments/staff/settings/system ❌ 403 |
| 6 | Website management | ✅ | AC6 — register → configure (theme/modules) → detail → activity trail → delete. New `GET /api/websites/:id` added |
| 7 | Business modules | ✅ | AC7 — `/me` module list, owner reconfiguration persists, module-scoped endpoints |
| 8 | Database persistence | ✅ | AC8 — product create→read→update→read (price/stock), payment create→read→refund status |
| 9 | API authorization | ✅ | AC9 — 13 protected endpoints 401 unauthenticated, mutations 401, wrong-role 403 on every family |
| 10 | Responsive mobile+desktop UI | ✅ automated portion / ⚠ visual pass is manual | AC10 asserts viewport meta, 1100/768 breakpoints, mobile sidebar+backdrop+hamburger, reduced-motion, no off-palette colors. **Open:** eyeball 375/768/1440 in a browser with the preview running |
| 11 | No critical application errors | ✅ | AC11 — `error_logs` delta = 0 across the whole acceptance run; health 200 |
| 12 | Backup & recovery | ✅ | AC12 — online backup → `.tar.gz` on disk → `tar -xzf` → PGlite opens → row counts match live DB. Restore script: `scripts/restore.mjs` |

Production configuration (§7 of the directive) is also asserted:
server refuses to boot with a weak `JWT_SECRET` in production; boots with zero
demo data, provisions a one-time admin, sets `Secure`/`HttpOnly` cookies.

## 3. Test results (final)

```
npm test                          → 64/64 pass
  server/tests/api.test.js        →  32 (Phase-1 contract + Phase-2 additions)
  server/tests/security.test.js   →  18 (new — adversarial, own server :3997)
  server/tests/acceptance.test.js →  14 (new — the 12 checks + 2 prod-config)
npm --prefix client test          →   3 pass (jsdom smoke, all routes)
npm run build                     → ✓ built in 4.17s
npm run db:verify                 → ✅ all database checks passed
```

Manual E2E (live `:3001` + Vite `:5173`, this session):

- role dashboards (admin/owner/staff) — all 200, owner scoped to own tenant
- permission denials (staff → customers/payments/staff/settings/system = 403)
- maintenance cycle: on → owner 503 / admin 200 / login 200 → off → **instant**
  recovery (settings write invalidates the 10 s cache)
- settings validation: `session_hours=99` → 400, `support_email=bad` → 400
- online backup → `velcor-2026-12-20T22-04-13-470Z.tar.gz` (4.9 MB) listed via API
- search (`/api/search?q=vel`), CSRF rejection (403), health `{ok:true,db:"ok"}`
- Vite proxy `/api` → `:3001` healthy; SIGTERM graceful shutdown observed

## 4. Security hardening delivered

- **Session revocation made real:** `users.session_version` (migration 005);
  password change/delete, client delete/suspend, and password reset bump it —
  every request verifies it, invalidating all outstanding JWTs.
- **Login abuse controls:** global 30/15-min IP limiter (stricter on prod) +
  per-account 5-attempt lockout; both bypassed for auth/me/logout.
- **Uploads:** 1 MB limit, extension allowlist matching actual content
  (sniffed magic bytes — rejects `.exe`-with-image-header, HTML, **SVG**),
  `Content-Disposition: attachment`, `nosniff` + sandbox CSP.
- **Settings write-through:** maintenance toggle, session-hours (1–72) and
  support-email validation, cache invalidation on change.
- **API authorization:** permission gates on every list/create/update/delete
  across clients/websites/orders/products/customers/payments/bookings/staff/
  notifications; cross-tenant reads/writes → 403; staff can't read other
  tenants or manage accounts.
- **Mass-assignment:** `client_id` never taken from request bodies (server
  derives it); user creation whitelists fields.
- **Production fail-fast:** dev `JWT_SECRET` refused; no demo seed in prod;
  first-boot admin provisioning with a printed one-time password.
- **CORS:** explicit allow-list (`CORS_ORIGIN`), credentials only for
  allow-listed origins; proxy-aware client IP for rate limiting.
- **Payments:** gateway credentials read from environment (env-only — never
  a request body); manual records remain fully functional.

## 5. Bugs found & fixed during Phase 2

| Bug | Found by | Fix |
|---|---|---|
| Owner/staff **dashboard 500** (`column "client_id" does not exist`) — existed since Phase 1, masked because only admins were tested | security suite | tenant branch of `recentClients` uses `WHERE id = $1` |
| **SVG accepted by upload** (stored-XSS vector) — the planned removal had silently not applied | security suite | removed from allowlist; suite asserts 400 |
| Missing `GET` detail routes (websites, bookings, products, payments, staff) → 404 instead of scoped reads | security suite | added with tenant asserts |
| Orders audit log crashed (`ref` undefined) | api suite | log the generated ref |
| Backup listed as `.tar` but content is **gzip** | restore drill | `.tar.gz` naming + restore script handles both layouts |
| Client dashboard `?days=` ignored `0`-edge / validated | acceptance | `validDate` regex + 400 on garbage dates |
| Dev-database admin password drifted from documented value during manual probing | E2E re-run | reset to `Admin@123`; suite uses isolated temp DBs |

## 6. Interface (Phase 2 changes)

- **Search:** Ctrl/Cmd-K palette; typed queries deep-link to resource lists
  with `?q=` pre-applied; results page shows matched resources per tenant.
- **Roles & permissions:** client owner sees the 17-permission catalog with
  checkboxes for staff accounts, a save prompt, and an enforcement hint.
- **Responsiveness:** 1100 px (collapse to icon rail) and 768 px (drawer +
  backdrop + hamburger, topbar/notif/modal/login reflow, scrollable tables).
- **Theme:** full black + beige/gold palette — all blue/pink/amber/purple
  remnants removed; focus-visible outlines, `prefers-reduced-motion` support.
- **More → API:** 4xx errors highlighted in gold instead of amber.
- **Pagination:** products/customers/payments use `?format=page` (server
  LIMIT/OFFSET + totals) with filter-changes-resets-page semantics.

## 7. Operational tooling

| Command | Purpose |
|---|---|
| `npm run db:verify` | FK/duplicate/orphan/CHECK/index/migration audit (snapshot-safe while API runs) |
| `npm run db:backup` | online backup via API (`--offline` for API-stopped copies) |
| `npm run db:restore -- <file> --yes` | destructive restore from a backup archive |
| `POST /api/system/backup` · `GET /api/system/backups` | admin UI triggers (System page) |

Runbook details: `docs/DEPLOYMENT.md`.

## 8. Known limitations / manual follow-ups

1. **Visual responsive pass (item 10):** breakpoints are asserted in tests;
   eyeball 375 / 768 / 1440 px in the running preview (login, dashboard,
   tables, drawer).
2. PGlite = single-writer per data directory → one API process per DB folder;
   migration path to managed PostgreSQL documented (DEPLOYMENT.md).
3. Real gateway credentials are env-only placeholders — Stripe/M-Pesa flows
   need keys before live money moves (manual records work today).
4. Password-reset email delivery remains a dev-mode console token (no SMTP
   wired); production checklist in SECURITY.md.
