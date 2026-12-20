# VELCOR Testing

## Suites

| Command | What it covers | Count |
|---|---|---|
| `npm test` | All server suites below | **64** |
| `node --test server/tests/api.test.js` | REST contract on a spawned server + temp DB: auth, CRUD for every resource, validation, tenant scoping, rate limiting, metrics, audit, pagination, product FK, backup/restore, password rotation | 32 |
| `node --test server/tests/security.test.js` | **Adversarial suite** (Phase 2): IDOR matrix (reads/writes/lists × foreign resources), escalation attempts (role/wildcard/client-create/staff), mass assignment, SQL injection probes, CSRF (missing + wrong token), JWT forgery (wrong secret, `alg:none`), session revocation via password change, upload abuse (SVG/HTML/EXE/fake-header/oversize), maintenance mode, login lockout | 18 |
| `node --test server/tests/acceptance.test.js` | The 12 project acceptance checks (AC1–AC12) + production-config behaviour (weak-secret refusal, empty-prod boot with one-time admin, Secure cookies) | 14 |
| `npm --prefix client test` | jsdom smoke: login screen, dashboard render, **every route renders without crashing** (incl. lazy chunks) | 3 |
| `npm run build` | Production bundle compiles (catches JSX/syntax regressions) | — |
| `npm run db:verify` | Schema audit: FKs + delete rules, duplicate keys, logical orphans, NULL tenant columns, CHECK constraints, hot-path indexes, migration history | — |

Each server suite **spawns its own API on a dedicated port** (api `:3999`,
security `:3997`, acceptance `:3995`) against a **temp PGlite directory** —
they never touch the development database and can run in parallel with a
live dev server.

## Conventions

- Tests are plain `node:test` (no framework install); client uses Vitest 3.
- Run a single suite by file: `node --test server/tests/security.test.js`
  (passing a directory is not supported by node --test in this version).
- Frontend tests mock `fetch` with **contract-shaped** responses (paged
  endpoints return `{rows,total,…}`; list endpoints return arrays) — a mock
  shape mismatch shows up as a render failure, which is the point.
- CI order: `npm test` → `npm --prefix client test` → `npm run build` →
  `npm audit --omit=dev` (informational).

## What each layer proves

1. **api.test** — the API behaves as documented (contract + happy paths).
2. **security.test** — the API *refuses* everything it should (hostile input).
3. **acceptance.test** — the project's 12 acceptance checks hold end-to-end,
   including backup → extract → open-with-PostgreSQL recovery.
4. **smoke.test** — the UI mounts every route against real response shapes.
5. **db:verify** — the persisted schema itself is relationally sound.
