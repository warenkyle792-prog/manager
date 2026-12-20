# VELCOR Deployment

## Local / demo

```bash
npm install && npm --prefix client install
npm run dev
```

## Production (single server)

```bash
export NODE_ENV=production
export JWT_SECRET="$(openssl rand -hex 32)"
export DB_PATH=/var/lib/velcor/velcor.db
export PORT=3001
npm install --omit=dev
npm --prefix client install && npm --prefix client run build
node server/server.js          # or via pm2/systemd
```

Serve `client/dist` with Nginx/Caddy and reverse-proxy `/api` → `:3001`, with TLS (Let's Encrypt). Example Nginx:

```nginx
server {
  listen 443 ssl;
  server_name admin.velcor.com;
  # ssl_certificate / ssl_certificate_key ...
  root /srv/velcor/client/dist;
  location /api/ { proxy_pass http://127.0.0.1:3001; proxy_set_header Host $host; }
  location / { try_files $uri /index.html; }
}
```

## PostgreSQL migration

1. Create the schema from `server/db.js` (tables are Postgres-compatible; change `AUTOINCREMENT` → `GENERATED ALWAYS AS IDENTITY`, `JSON` → `JSONB`).
2. Replace `node:sqlite` in `server/db.js` with `pg` (pool) — keep the same function signatures.
3. Add indexes: `CREATE INDEX ON orders(client_id); CREATE INDEX ON products(client_id);` etc.
4. Run seed once (`node server/seed.js` equivalent) then change the default passwords.

## Environment variables

| Var | Default | Purpose |
|---|---|---|
| `PORT` | `3001` | API port |
| `DB_PATH` | `./velcor.db` | SQLite path |
| `JWT_SECRET` | dev-only | **Must override in prod** |
| `NODE_ENV` | dev | `production` enables Secure cookies |

## Backups

SQLite: copy `velcor.db` (WAL checkpoint first). Postgres: `pg_dump` + WAL archiving. Test restore quarterly.
