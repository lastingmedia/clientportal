import { db } from "../db";
import * as google from "./google";
import * as mail from "./mail";
import { getStudioSettings } from "./setup";
import { addMinutes, nowLocal } from "./time";
import { writeEvent } from "./bookings";

// Does an engineer's own calendar clash with a session assigned to them? Ported from the plugin's check_conflicts. Nothing is changed
// automatically: the admins are told once, and the flag clears by itself when the clash goes away or the engineer is reassigned.
type Block = { start: string; end: string };

// Is anything other than this session on the engineer's calendar during the session or its trailing buffer? Returns the offending busy block or null.
// Free/busy only gives merged busy intervals, never event identities. Two cases:
//  - the session does NOT show as busy (invites set to "free", or the engineer declined): busy blocks don't cover the session, so every busy
//    block is personal and any overlap is a conflict. Exact.
//  - the session DOES show as busy (the default): Google merges it with any overlapping personal event into one block. Subtracting this engineer's
//    own sessions leaves only unexplained time; anything left touching the session or its buffer is a conflict. What can't be seen in this mode:
//    a personal event entirely inside the session, or one that starts before it and ends inside it, are hidden by the session's own busy block.
export function findConflict(busy: Block[], start: string, end: string, own: Block[], bufferMinutes: number): Block | null {
  const windowEnd = addMinutes(end, bufferMinutes);
  const overlapping = busy.filter((b) => b.start < windowEnd && start < b.end);
  if (!overlapping.length) return null;
  let cursor = start;
  for (const b of [...overlapping].sort((x, y) => x.start.localeCompare(y.start))) if (b.start <= cursor && b.end > cursor) cursor = b.end;
  if (cursor < end) return overlapping[0]; // the session itself isn't showing as busy
  let residual = overlapping;
  for (const o of own) residual = google.subtractInterval(residual, o.start, o.end);
  return residual.find((b) => b.start < windowEnd && start < b.end) ?? null;
}

export async function runConflictCheck(): Promise<number> {
  if (!google.isConnected()) return 0;
  await google.refreshBusy();
  const now = nowLocal(), until = addMinutes(now, google.BUSY_HORIZON_DAYS * 1440), buffer = getStudioSettings().bufferMinutes;
  const rows = db.prepare(
    `SELECT b.id, b.start_at, b.end_at, b.engineer_conflict_at, b.engineer_id, e.name AS engineer_name, e.calendar_id
     FROM studio_bookings b JOIN studio_engineers e ON e.id = b.engineer_id
     WHERE b.status = 'confirmed' AND b.start_at > ? AND b.start_at < ? ORDER BY b.start_at`).all(now, until) as { id: number; start_at: string; end_at: string; engineer_conflict_at: number | null; engineer_id: number; engineer_name: string; calendar_id: string }[];
  let fresh = 0;
  for (const b of rows) {
    if (!google.clean(b.calendar_id)) continue;
    const own = (db.prepare("SELECT start_at AS start, end_at AS end FROM studio_bookings WHERE engineer_id = ? AND status = 'confirmed' AND end_at > ?").all(b.engineer_id, now)) as Block[];
    const conflict = findConflict(google.busyBlocks(b.calendar_id), b.start_at, b.end_at, own, buffer);
    if (conflict && !b.engineer_conflict_at) {
      db.prepare("UPDATE studio_bookings SET engineer_conflict_at = ? WHERE id = ?").run(Date.now(), b.id);
      writeEvent("engineer_conflict", b.id, { engineer: b.engineer_name, busyFrom: conflict.start, busyTo: conflict.end }, null);
      mail.engineerConflict(b.id, b.engineer_name, conflict);
      fresh++;
    } else if (!conflict && b.engineer_conflict_at) db.prepare("UPDATE studio_bookings SET engineer_conflict_at = NULL WHERE id = ?").run(b.id);
  }
  return fresh;
}
