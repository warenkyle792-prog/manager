# VELCOR Security

## Controls implemented

| Risk | Control |
|---|---|
| Weak passwords | bcrypt (cost 10), min 8 chars, never stored in plaintext |
| Brute force | Global rate limit (30/15 min per IP, stricter in prod) + per-account lockout after 5 fails for 15 min; auth/me/logout exempt so users can always recover |
| Stolen/leaked JWT | Per-user `session_version` (migration 005): password change, password reset, account deletion/suspend bump it — every request verifies it, instantly revoking all outstanding tokens |
| Session hijack | JWT in `httpOnly` cookie, `SameSite=Lax`, `Secure` in production, lifetime capped at 1–72 h (`SESSION_HOURS` / Settings page) |
| CSRF | Double-submit cookie + `X-CSRF-Token` header on all mutations (auth routes rate-limited instead) |
| IDOR / cross-tenant access | Server derives `client_id` from the session (never from the body); every read/write/detail route asserts ownership → `403`; lists are tenant-filtered — full matrix in `server/tests/security.test.js` |
| SQL injection | 100% parameterized queries; 9 injection probes in the security suite |
| XSS | React escaping; JSON API; Helmet headers; uploads served as `attachment` with `nosniff` + sandbox CSP; **SVG uploads rejected** (executable markup) |
| Malicious uploads | 1 MB limit, magic-byte sniffing (declared type must match real content), extension allowlist — rejects HTML/JS/EXE hidden behind image headers |
| Privilege escalation | RBAC middleware per route + 17-family permission catalog for CLIENT_STAFF; staff routes require SUPER_ADMIN/VELCOR_STAFF/CLIENT_OWNER; client role/module lists are whitelisted on write |
| Mass assignment | Writes whitelist known fields (`role`, `is_active`, `permissions`, `client_id` never taken from the request body) |
| Account takeover | Password reset tokens hashed (SHA-256), 1 h expiry, single-use; token also bumps `session_version` |
| Insider / disputes | Audit log on every mutation (user, client, action, IP, time) — client users see only their tenant's trail |
| Suspended clients | Login blocked with clear message; suspend/delete bump session versions; data preserved for reactivation |
| Dependency drift | `npm audit` in CI (see TESTING.md) |

## What is NOT security

- Hiding admin URLs. All routes require authentication + authorization server-side.
- Client-side checks. Every permission is re-checked in the API (smoke suites assert the 403s).
- Trusting `client_id`, `role`, or `permissions` from a request body — the server ignores them.

## Production hardening checklist

- [ ] `JWT_SECRET` — 32+ random chars in a secret manager (**the server refuses to boot without it**)
- [ ] `NODE_ENV=production` (Secure cookies, no demo seed, strict CORS default)
- [ ] `ADMIN_EMAIL`/`ADMIN_PASSWORD` set for first-boot provisioning (or record the generated password it prints once)
- [ ] HTTPS everywhere (TLS 1.2+), HSTS at the proxy
- [ ] `DB_PATH` on durable storage **outside** the repo, nightly `npm run db:backup` + off-server copy
- [ ] Quarterly restore drill (`scripts/restore.mjs`) + `npm run db:verify`
- [ ] Email provider wired for password-reset (dev returns token in response — disable in prod)
- [ ] `npm audit` in CI; upload directory excluded from web-root execution (already: attachment + CSP)
