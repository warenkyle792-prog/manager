# VELCOR Testing — strategy & results

Two automated suites plus a manual E2E pass. Last run: **2026-12-20**.

## 1. API integration suite — `npm test` → **32/32 pass**

`server/tests/api.test.js` spawns the real server on port **3999** with a
throwaway PostgreSQL database (`DB_PATH` → temp dir), waits for `/api/health`,
then runs the suite and tears everything down.

| Area | Cases |
|---|---|
| Auth | admin login, wrong password 401, unauthenticated 401, forgot → reset → login with new password |
| Session/CSRF | session cookie issued; mutation without `x-csrf-token` → 403 |
| RBAC | CLIENT_STAFF can `GET /orders` but `POST /orders` → 403 and `GET /customers` → 403 (no permission) |
| Tenant isolation | owner list = 1 own client; `GET /clients/{other}` → 403; owner orders all `client_id=1`; `/system/*` → 403 for clients; search scoped |
| Clients | pagination + sorting; create client auto-creates website + owner; suspend blocks login (403) → reactivate restores it |
| Orders | paged shape; create computes total from items server-side; detail has items + history; status change appends history; invalid status 400 |
| Products/categories | category create + duplicate 400; product create with uploaded image; `/uploads/{file}` served 200 |
| Payments | manual record (`gateway: Manual`), refund workflow statuses, invalid refund status 400 |
| Bookings | create, status update, invisible to other tenants |
| Analytics | sales aggregates; CSV export starts with `ref,customer_name,total,status,fulfillment,date`; product performance from real `order_items` |
| System | health = PostgreSQL + ≥4 migrations + row counts; security events contain `LOGIN_FAILED`; API metrics recorded |
| Abuse | 5 failed logins → account locked (423 even with correct password) |
| Audit | LOGIN, CLIENT_CREATED, ORDER_CREATED, ORDER_STATUS, PAYMENT_RECORDED, STAFF_CREATED all present |

```bash
npm test        # node --test server/tests/*.test.js
```

## 2. Frontend smoke suite — `npm --prefix client test` → **3/3 pass**

Vitest + jsdom + Testing Library; `fetch` is routed to the real API contract
shapes. Covers: unauthenticated → login page; authenticated → dashboard with
stats; all 12 routes render without crashing (catches undefined-access and
hook-shape regressions).

```bash
npm --prefix client test
# or: cd client && npx vitest run --environment jsdom
```

## 3. Build check

```bash
npm run build    # vite production build (must stay green before any commit)
```

## 4. Manual E2E pass (through the Vite proxy, 2026-12-20)

`login → dashboard stats → categories → order detail (items+history) → image
upload + static fetch → CSV export → create client → suspend → login blocked →
reactivate → login OK → delete temp client → SPA served` — all ✅.

UI checks: login/logout, session persistence, order status flow, search
(Ctrl+K), notifications, staff enable/disable, password change, settings save,
mobile sidebar (hamburger) and stacking grids.
