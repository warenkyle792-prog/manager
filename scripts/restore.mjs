#!/usr/bin/env node
// VELCOR database restore from a backup (server/backups/*.tar.gz).
// RESTORE DESTROYS THE CURRENT DATA DIRECTORY. The API must be stopped.
//
// Usage:
//   node scripts/restore.mjs server/backups/velcor-2026-....tar.gz
//   node scripts/restore.mjs <backup.tar.gz> --target /path/to/db   # custom DB_PATH
//   node scripts/restore.mjs <backup.tar.gz> --yes                  # skip confirmation
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const backup = args.find(a => !a.startsWith('--'));
const targetIdx = args.indexOf('--target');
const DB_PATH = targetIdx > -1 ? path.resolve(args[targetIdx + 1]) : path.resolve(ROOT, process.env.DB_PATH || 'server/data/velcor-pg');
const YES = args.includes('--yes');

if (!backup || !fs.existsSync(backup)) {
  console.error('Usage: node scripts/restore.mjs <backup.tar.gz> [--target DIR] [--yes]');
  process.exit(2);
}

// safety: refuse if something is listening on the API port (likely the running server)
try {
  const r = await fetch('http://localhost:3001/api/health', { signal: AbortSignal.timeout(1500) });
  if (r.ok && !YES) {
    console.error('❌ The API appears to be running on :3001. Stop it first (it holds the database lock), then re-run.');
    process.exit(3);
  }
} catch { /* not running — good */ }

if (fs.existsSync(DB_PATH) && !YES) {
  console.error(`⚠️  ${DB_PATH} already exists and will be REPLACED.`);
  console.error('   Re-run with --yes to confirm (take a fresh backup first if unsure).');
  process.exit(3);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'velcor-restore-'));
const tar = spawnSync('tar', ['-xzf', path.resolve(backup), '-C', tmp], { encoding: 'utf8' });
if (tar.status !== 0) { console.error('tar failed:', tar.stderr); process.exit(1); }

// handle both layouts: flat data dir (PG_VERSION at root) or nested (velcor-pg/…)
let src = tmp;
if (!fs.existsSync(path.join(tmp, 'PG_VERSION'))) {
  const sub = fs.readdirSync(tmp).find(d => fs.existsSync(path.join(tmp, d, 'PG_VERSION')));
  if (!sub) { console.error('❌ Backup does not contain a PostgreSQL data directory.'); process.exit(1); }
  src = path.join(tmp, sub);
}

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
if (fs.existsSync(DB_PATH)) fs.rmSync(DB_PATH, { recursive: true, force: true });
fs.cpSync(src, DB_PATH, { recursive: true });
fs.rmSync(tmp, { recursive: true, force: true });

console.log(`✅ Restored ${backup}`);
console.log(`   → ${DB_PATH}`);
console.log('   Start the API now: npm run dev:server   (migrations re-run automatically and are idempotent)');
