# VELCOR Security

## Controls implemented

| Risk | Control |
|---|---|
| Weak passwords | bcrypt (cost 10), min 8 chars, never stored in plaintext |
| Brute force | Rate limit (30/15min) + lockout after 5 fails for 15 min |
| Session hijack | JWT in `httpOnly` cookie, `SameSite=Lax`, `Secure` in prod, 8h expiry |
| CSRF | Double-submit cookie + `X-CSRF-Token` header on all mutations |
| IDOR / cross-tenant access | Server derives `client_id` from session; all queries tenant-filtered; `403` on mismatch |
| SQL injection | 100% parameterized queries (no string interpolation) |
| XSS | React escaping; JSON API; Helmet headers |
| Privilege escalation | RBAC middleware per route + permission checks for staff |
| Account takeover | Password reset tokens hashed (SHA-256), 1h expiry, single-use |
| Insider / disputes | Audit log on every mutation (user, client, action, IP, time) |
| Suspended clients | Login blocked with clear message; data preserved for reactivation |

## What is NOT security

- Hiding admin URLs. All routes require authentication + authorization server-side.
- Client-side checks. Every permission is re-verified in the API.

## Production hardening checklist

- [ ] `JWT_SECRET` — long random value, stored in secret manager
- [ ] `NODE_ENV=production` (enables `Secure` cookies)
- [ ] HTTPS everywhere (TLS 1.2+), HSTS header
- [ ] PostgreSQL with least-privilege DB user
- [ ] Email provider wired for password-reset (dev returns token in response — disable in prod)
- [ ] Backups + point-in-time recovery tested
- [ ] Dependency scanning (`npm audit`) in CI
