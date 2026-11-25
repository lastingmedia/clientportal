import { db } from "./db";

// Sliding-window limiter stored in the shared database, so the limit holds across every process using it
// (the in-memory version gave each instance its own allowance). One immediate transaction makes the
// count-then-insert atomic. Swap this file for Redis if you ever outgrow a shared SQLite file.
export function limited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const attempt = db.transaction(() => {
    db.prepare("DELETE FROM rate_limits WHERE key = ? AND ts < ?").run(key, now - windowMs);
    const { n } = db.prepare("SELECT COUNT(*) AS n FROM rate_limits WHERE key = ?").get(key) as { n: number };
    db.prepare("INSERT INTO rate_limits (key, ts) VALUES (?, ?)").run(key, now); // rejected attempts count too
    return n >= max;
  });
  const blocked = attempt.immediate();
  if (Math.random() < 0.01) db.prepare("DELETE FROM rate_limits WHERE ts < ?").run(now - 24 * 3600_000); // housekeeping
  return blocked;
}
