#!/usr/bin/env node
// VELCOR database backup.
// Primary: online backup through the running API (POST /api/system/backup).
// Fallback: offline copy of the data directory (API must be stopped).
//
// Usage:
//   node scripts/backup.mjs                      # online, uses .env-ish defaults
//   API_URL=http://localhost:3001 ADMIN_EMAIL=... ADMIN_PASSWORD=... node scripts/backup.mjs
//   node scripts/backup.mjs --offline            # copy DB_PATH while API is stopped
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const API_URL = process.env.API_URL || 'http://localhost:3001';
const DB_PATH = path.resolve(ROOT, process.env.DB_PATH || 'server/data/velcor-pg');
const BACKUP_DIR = path.resolve(ROOT, 'server/backups');

async function login(email, password) {
  const pre = await fetch(`${API_URL}/api/health`);
  if (!pre.ok) throw new Error(`API not reachable at ${API_URL}`);
  const csrfRes = await fetch(`${API_URL}/api/health`);
  const cookies = csrfRes.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const res = await fetch(`${API_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'Application/json', Cookie: cookies },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(`Login failed (${res.status}): ${await res.text()}`);
  const jar = new Map();
  for (const c of res.headers.getSetCookie()) {
    const [kv] = c.split(';'); const i = kv.indexOf('=');
    jar.set(kv.slice(0, i), kv.slice(i + 1));
  }
  return jar;
}

async function onlineBackup() {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) {
    console.error('Online backup needs ADMIN_EMAIL and ADMIN_PASSWORD (SUPER_ADMIN), or use --offline with the API stopped.');
    process.exit(2);
  }
  const jar = await login(email, password);
  const cookieStr = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const res = await fetch(`${API_URL}/api/system/backup`, {
    method: 'POST',
    headers: { Cookie: cookieStr, 'X-CSRF-Token': jar.get('velcor_csrf') || '' },
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`Backup failed: ${JSON.stringify(body)}`);
  console.log(`✅ Online backup created: server/backups/${body.name} (${(body.size / 1024 / 1024).toFixed(1)} MB)`);
}

async function offlineBackup() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  if (!fs.existsSync(DB_PATH)) { console.error(`No database at ${DB_PATH}`); process.exit(1); }
  const name = `velcor-offline-${new Date().toISOString().replace(/[:.]/g, '-')}.tar.gz`;
  const out = path.join(BACKUP_DIR, name);
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync('tar', ['-czf', out, '-C', path.dirname(DB_PATH), path.basename(DB_PATH)], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`tar failed: ${r.stderr}`);
  console.log(`✅ Offline backup created: server/backups/${name} (${(fs.statSync(out).size / 1024 / 1024).toFixed(1)} MB)`);
  console.log('   (API must be stopped for an offline copy — it holds an exclusive lock on the data directory.)');
}

if (process.argv.includes('--offline')) await offlineBackup();
else await onlineBackup();
