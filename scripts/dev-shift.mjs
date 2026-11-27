// DEVELOPMENT ONLY. Moves one studio booking to start N minutes from now (studio time), keeping its length, so you can test things that normally need
// time to pass: session reminders, the balance charge when a session ends, close-out, overtime. It edits the local database directly.
//
//   node scripts/dev-shift.mjs <bookingId> <minutesFromNow> --yes
//
// Examples:  node scripts/dev-shift.mjs 4 -150 --yes   (a 2-hour session that ended 30 minutes ago)
//            node scripts/dev-shift.mjs 4 30 --yes     (starts in 30 minutes)
// It refuses to run against a production-looking setup, and always asks for --yes.
import Database from "better-sqlite3";
import path from "node:path";

const [id, minutes] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!id || minutes === undefined || !process.argv.includes("--yes")) { console.error("Usage: node scripts/dev-shift.mjs <bookingId> <minutesFromNow> --yes"); process.exit(1); }
if (process.env.NODE_ENV === "production" || /^https:\/\//.test(process.env.APP_URL ?? "")) { console.error("Refusing to run: this looks like a production setup. This tool is for local testing only."); process.exit(1); }

const tz = process.env.STUDIO_TIMEZONE || "America/Chicago";
const pad = (n) => String(n).padStart(2, "0");
const local = (ms) => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`; };
const wall = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +s.slice(11, 13), +s.slice(14, 16), +s.slice(17, 19)); // a studio wall-clock string as plain arithmetic

const dir = process.env.DATA_DIR || path.join(process.cwd(), "data");
const db = new Database(path.join(dir, "review.db"));
const b = db.prepare("SELECT id, status, start_at, end_at, balance_charge_status FROM studio_bookings WHERE id = ?").get(Number(id));
if (!b) { console.error(`No booking ${id} in ${dir}/review.db`); process.exit(1); }

const length = wall(b.end_at) - wall(b.start_at);
const start = local(Date.now() + Number(minutes) * 60_000);
const end = local(Date.now() + Number(minutes) * 60_000 + length);
db.prepare(`UPDATE studio_bookings SET start_at = ?, end_at = ?, balance_due_at = CASE WHEN balance_charge_status IN ('pending', 'processing') THEN ? ELSE balance_due_at END,
  reminder_5d_sent_at = NULL, reminder_sent_at = NULL, reminder_morning_sent_at = NULL, google_dirty = CASE WHEN status = 'confirmed' THEN 1 ELSE google_dirty END, updated_at = ? WHERE id = ?`).run(start, end, end, Date.now(), Number(id));
console.log(`Booking ${id} (${b.status}): ${b.start_at} to ${b.end_at}  ->  ${start} to ${end} (${tz}). Reminder flags cleared.`);
