#!/usr/bin/env node
// Restores the database from a backup made by `npm run backup`.
//
//   STOP THE APP FIRST.   npm run restore -- /path/to/review-YYYYMMDD-HHMMSS.db[.gz] [--force]
//
// The backup is verified before anything is touched, and the current database is moved aside (never
// deleted), so a restore can itself be undone.
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import zlib from "node:zlib";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const force = args.includes("--force");
const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(process.cwd(), "data");
const target = path.join(dataDir, "review.db");
if (!file || !fs.existsSync(file)) { console.error("Usage: npm run restore -- <backup file> [--force]\nBackup not found."); process.exit(2); }

// best-effort guard: a running worker holds a live lease in the database we are about to replace
if (fs.existsSync(target) && !force) {
  try {
    const cur = new Database(target, { readonly: true });
    const lease = cur.prepare("SELECT holder FROM leases WHERE expires_at > ?").get(Date.now());
    cur.close();
    if (lease) { console.error(`An instance looks like it is running (lease held by ${lease.holder}). Stop the app first, or pass --force.`); process.exit(1); }
  } catch {}
}

const tmp = path.join(dataDir, `.restore-${process.pid}.db`);
fs.mkdirSync(dataDir, { recursive: true });
if (file.endsWith(".gz")) await pipeline(fs.createReadStream(file), zlib.createGunzip(), fs.createWriteStream(tmp));
else fs.copyFileSync(file, tmp);

try {
  const b = new Database(tmp, { readonly: true });
  const ok = b.pragma("integrity_check", { simple: true }) === "ok" && b.pragma("foreign_key_check").length === 0;
  const has = b.prepare("SELECT 1 FROM sqlite_master WHERE name = 'assets'").get();
  b.close();
  if (!ok || !has) throw new Error("integrity check failed or this is not a Review database");
} catch (e) {
  for (const x of ["", "-wal", "-shm"]) fs.rmSync(tmp + x, { force: true });
  console.error(`Refusing to restore: ${file} is not a valid backup (${e.message}). Nothing was changed.`);
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(".", "").replace("T", "-").replace("Z", "");
let aside = null;
if (fs.existsSync(target)) {
  aside = `${target}.pre-restore-${stamp}`;
  fs.renameSync(target, aside);
}
for (const ext of ["-wal", "-shm"]) fs.rmSync(target + ext, { force: true }); // stale journal from the old database
for (const ext of ["-wal", "-shm"]) fs.rmSync(tmp + ext, { force: true }); // and the empty ones opening the temp copy created
fs.renameSync(tmp, target);
console.log(JSON.stringify({ ok: true, restored: file, previousDatabase: aside }));
console.log("Start the app again. The previous database was kept; delete it once you are happy.");
