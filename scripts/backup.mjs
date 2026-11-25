#!/usr/bin/env node
// Consistent online backup of the SQLite database, safe to run while the app is serving traffic.
//
//   npm run backup [-- --dir /backups --keep 14 --gzip --with-uploads]
//
// Uses SQLite's backup API (a transactionally consistent snapshot, not a file copy of a live WAL
// database), then opens the copy and verifies it before trusting it. Old backups are pruned.
// With STORAGE=s3 the uploads live in your bucket (turn on bucket versioning); with local storage
// add --with-uploads to copy the uploads directory next to the database snapshot.
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import zlib from "node:zlib";

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const val = (f, d) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : d; };
const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(process.cwd(), "data");
const src = path.join(dataDir, "review.db");
const dir = path.resolve(val("--dir", process.env.BACKUP_DIR ?? path.join(dataDir, "backups")));
const keep = Math.max(1, Number(val("--keep", process.env.BACKUP_KEEP ?? 14)));

if (!fs.existsSync(src)) { console.error(`No database at ${src}`); process.exit(2); }
fs.mkdirSync(dir, { recursive: true });

const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(".", "").replace("T", "-").replace("Z", ""); // UTC with milliseconds: sortable, and rapid runs never collide
const dest = path.join(dir, `review-${stamp}.db`);
if (fs.existsSync(dest) || fs.existsSync(dest + ".gz")) { console.error(`Refusing to overwrite ${dest}`); process.exit(2); }

const live = new Database(src, { fileMustExist: true });
live.pragma("busy_timeout = 10000");
try {
  await live.backup(dest); // consistent snapshot even while other processes write
} finally { live.close(); }

// A backup you have not opened is a hope, not a backup.
const copy = new Database(dest, { readonly: true });
const integrity = copy.pragma("integrity_check", { simple: true });
const fk = copy.pragma("foreign_key_check");
const count = (t) => { try { return copy.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n; } catch { return null; } };
const tables = Object.fromEntries(["assets", "versions", "comments", "shares", "notifications"].map((t) => [t, count(t)]));
copy.close();
for (const ext of ["-wal", "-shm"]) fs.rmSync(dest + ext, { force: true }); // opening a WAL-mode copy can leave empty journal files
if (integrity !== "ok" || fk.length) {
  fs.rmSync(dest, { force: true });
  console.error(`Backup FAILED verification (integrity: ${integrity}, foreign key violations: ${fk.length}). The bad copy was removed.`);
  process.exit(1);
}

let final = dest;
if (flag("--gzip")) {
  await pipeline(fs.createReadStream(dest), zlib.createGzip({ level: 9 }), fs.createWriteStream(dest + ".gz"));
  fs.rmSync(dest);
  final = dest + ".gz";
}
if (flag("--with-uploads")) {
  const up = path.join(dataDir, "uploads");
  if (fs.existsSync(up)) fs.cpSync(up, path.join(dir, `uploads-${stamp}`), { recursive: true });
}

// keep the newest N database backups (and their matching uploads copies)
const all = fs.readdirSync(dir).filter((f) => /^review-\d{8}-\d{9}\.db(\.gz)?$/.test(f)).sort();
for (const old of all.slice(0, Math.max(0, all.length - keep))) {
  fs.rmSync(path.join(dir, old), { force: true });
  fs.rmSync(path.join(dir, `uploads-${old.match(/^review-(\d{8}-\d{9})/)[1]}`), { recursive: true, force: true });
}
console.log(JSON.stringify({ ok: true, file: final, bytes: fs.statSync(final).size, integrity, rows: tables, kept: Math.min(all.length, keep) }));
