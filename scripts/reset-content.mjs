#!/usr/bin/env node
// Start from a clean slate: removes every project, folder, file, comment, share link and notification, and
// keeps your people (admins, team members, clients), their passwords, and the site settings.
//
//   npm run reset:content -- --yes [--clients] [--keep-archive-dir <dir>]
//
// Before deleting anything it writes a complete archive (a verified database snapshot plus a copy of the
// uploaded files) to data/reset-archive-<timestamp>/, so nothing is unrecoverable. Stop the app first.
//   --clients   also remove client accounts (team members and admins are always kept)
import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(process.cwd(), "data");
const dbFile = path.join(dataDir, "review.db");
if (!fs.existsSync(dbFile)) { console.error(`No database at ${dbFile}`); process.exit(2); }

const db = new Database(dbFile, { fileMustExist: true });
db.pragma("busy_timeout = 10000");
const count = (t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
const exists = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);
const tables = ["projects", "folders", "assets", "versions", "comments", "comment_files", "shares", "notifications"].filter(exists);

console.log("This will delete:");
for (const t of tables) console.log(`  ${String(count(t)).padStart(5)}  ${t}`);
if (flag("--clients")) console.log(`  ${String(db.prepare("SELECT COUNT(*) n FROM users WHERE role = 'client'").get().n).padStart(5)}  client accounts`);
console.log("and keep: admins, team members" + (flag("--clients") ? "" : ", clients") + ", passwords, settings.");
if (!flag("--yes")) { console.log("\nNothing was changed. Run again with --yes to go ahead."); process.exit(0); }
if (process.env.STORAGE === "s3") { console.error("STORAGE=s3: files live in your bucket and are not touched by this script. Remove them there if you want them gone."); }

// 1. archive everything first
const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "").replace("T", "-");
const arc = path.join(dataDir, `reset-archive-${stamp}`);
fs.mkdirSync(arc, { recursive: true });
await db.backup(path.join(arc, "review.db"));
const chk = new Database(path.join(arc, "review.db"), { readonly: true });
if (chk.pragma("integrity_check", { simple: true }) !== "ok") { console.error("Archive failed its integrity check; nothing was deleted."); process.exit(1); }
chk.close();
const uploads = path.join(dataDir, "uploads");
if (fs.existsSync(uploads)) fs.cpSync(uploads, path.join(arc, "uploads"), { recursive: true });
console.log(`\nArchived to ${arc}`);

// 2. delete, children before parents
const order = ["comment_mentions", "comment_files", "status_history", "comments", "notifications", "share_reviewers", "share_assets", "shares", "versions", "assets", "folders", "projects"].filter(exists);
db.transaction(() => {
  for (const t of order) db.prepare(`DELETE FROM ${t}`).run();
  if (exists("sessions") && flag("--clients")) db.prepare("DELETE FROM sessions WHERE email IN (SELECT email FROM users WHERE role = 'client')").run();
  if (flag("--clients")) {
    for (const t of ["login_tokens", "notification_prefs"]) if (exists(t)) db.prepare(`DELETE FROM ${t} WHERE email IN (SELECT email FROM users WHERE role = 'client')`).run();
    db.prepare("DELETE FROM users WHERE role = 'client'").run();
  }
})();
db.exec("VACUUM");
db.close();

// 3. delete the uploaded files (the archive holds a copy)
let removed = 0;
if (process.env.STORAGE !== "s3" && fs.existsSync(uploads)) {
  for (const f of fs.readdirSync(uploads)) { fs.rmSync(path.join(uploads, f), { force: true, recursive: true }); removed++; }
}
console.log(`Deleted the content and ${removed} uploaded files. Start the app again; it will begin empty.`);
console.log(`To undo: stop the app, then copy ${path.join(arc, "review.db")} over ${dbFile} and the archive's uploads folder back.`);
