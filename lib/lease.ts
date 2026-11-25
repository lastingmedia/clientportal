import crypto from "node:crypto";
import os from "node:os";
import { db } from "./db";

// Identifies this process among others sharing the same database file.
export const INSTANCE_ID = `${os.hostname()}:${process.pid}:${crypto.randomBytes(3).toString("hex")}`;

// A named, expiring lock in the database: at most one holder at a time, renewable by the holder, and
// automatically up for grabs once the holder stops renewing (crash, deploy, hang). It is one atomic
// statement, so processes racing for it cannot both win.
export function acquireLease(name: string, ttlMs: number, holder = INSTANCE_ID): boolean {
  const now = Date.now();
  const r = db
    .prepare(
      `INSERT INTO leases (name, holder, expires_at) VALUES (?, ?, ?)
       ON CONFLICT(name) DO UPDATE SET holder = excluded.holder, expires_at = excluded.expires_at
       WHERE leases.holder = excluded.holder OR leases.expires_at < ?`
    )
    .run(name, holder, now + ttlMs, now);
  return r.changes > 0;
}

export function releaseLease(name: string, holder = INSTANCE_ID) {
  db.prepare("DELETE FROM leases WHERE name = ? AND holder = ?").run(name, holder);
}

export function leaseHolder(name: string): string | null {
  const r = db.prepare("SELECT holder FROM leases WHERE name = ? AND expires_at > ?").get(name, Date.now()) as { holder: string } | undefined;
  return r?.holder ?? null;
}
