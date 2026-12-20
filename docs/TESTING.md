# VELCOR Testing — results

All tests run against the live API (curl) on 2026-12-20.

| # | Test | Result |
|---|---|---|
| 1 | Super Admin login (`admin@velcor.com`) | ✅ Returns user + session cookie |
| 2 | Wrong password | ✅ `401 Invalid email or password` |
| 3 | Unauthenticated API access | ✅ `401 Not authenticated` |
| 4 | Dashboard stats (master) | ✅ 12 clients, 12 websites, revenue, visitors, distribution 10/1/1, top websites |
| 5 | Create client (master) | ✅ Creates client + website + owner account |
| 6 | Client login (`bakery@velcor.com`) | ✅ Sees only `Velcor Bakery` |
| 7 | Tenant isolation — client orders | ✅ 10 orders, all `client_id=1` |
| 8 | IDOR — client requests `/api/clients/4` | ✅ `403 Access denied` |
| 9 | Order status update | ✅ `Pending → Completed`, audit logged |
| 10 | Audit logs | ✅ 10 entries, latest action correct |
| 11 | Password recovery | ✅ Hashed token issued (dev mode) |
| 12 | CSRF — mutation without token | ✅ `403 CSRF validation failed` |
| 13 | Frontend production build | ✅ `vite build` succeeds |
| 14 | API proxy (Vite → :3001) | ✅ `/api/health` + login via :5173 work |

## Manual checks in the UI

- Login/logout, session persistence, suspended-client block
- CRUD on Clients/Websites/Orders/Products/Customers/Payments (create → edit → delete)
- Order status dropdown, search (Ctrl+K), notifications mark-read
- Staff enable/disable, password change, settings save
- Mobile: sidebar collapses to hamburger; grids stack

## Re-run

```bash
npm run dev
# then repeat the curl checks above, or use the UI with the demo accounts in README.md
```
