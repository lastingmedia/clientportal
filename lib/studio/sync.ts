import { db } from "../db";
import { log } from "../log";
import { baseUrl } from "../notify";
import { getRoom } from "./availability";
import { loadBooking, writeEvent, type BookingFull } from "./bookings";
import * as google from "./google";
import * as mail from "./mail";
import { addMinutes, nowLocal, studioTz } from "./time";

// Pushes confirmed bookings to Google Calendar: create, update, delete. One-way. A change to a booking only sets its `google_dirty` flag (a
// database write, so it can't fail); this module does the network part, right after the change and again on every worker tick, so a Google
// outage never blocks a booking and a failed sync heals itself. Ported from the plugin's lifecycle hooks, with two improvements: failures are
// retried automatically, and an event deleted by hand is recreated.
type Engineer = { id: number; name: string; email: string };
const engineerOf = (id: number | null) => (id ? (db.prepare("SELECT id, name, email FROM studio_engineers WHERE id = ?").get(id) as Engineer | undefined) : undefined);

function eventBody(b: BookingFull, roomName: string, engineer: Engineer | undefined) {
  const lines = [`Client: ${b.client_name} (${b.client_email}${b.client_phone ? `, ${b.client_phone}` : ""})`];
  if (b.show_title) lines.push(`Show: ${b.show_title}`);
  if ((b as BookingFull & { studio_look?: string }).studio_look) lines.push(`Look: ${(b as BookingFull & { studio_look?: string }).studio_look}`);
  if (b.notes) lines.push(`Notes: ${b.notes}`);
  if (engineer) lines.push(`Engineer: ${engineer.name}`);
  lines.push(`Open in the studio app: ${baseUrl() ?? ""}/studio`);
  return {
    summary: `${roomName} — ${b.client_name}`,
    description: lines.join("\n"),
    // start_at/end_at are naive studio times: a timeZone next to a bare dateTime tells Google which zone they are in, so nothing is converted here
    start: { dateTime: b.start_at.replace(" ", "T"), timeZone: studioTz() },
    end: { dateTime: b.end_at.replace(" ", "T"), timeZone: studioTz() },
    extendedProperties: { private: { studio_booking_id: String(b.id) } },
    // The engineer is invited rather than written to: the system only has free/busy access to their calendar, and an invitation is what puts the
    // session there. "Free" lets the conflict check see their personal events exactly; "busy" keeps colleagues from booking them over a session.
    attendees: engineer && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(engineer.email) ? [{ email: engineer.email, displayName: engineer.name }] : [],
    transparency: google.engineerInvitesBusy() ? "opaque" : "transparent",
  };
}

const enc = encodeURIComponent;
const gone = (status: number) => status === 404 || status === 410;
export type SyncOutcome = "ok" | "skipped" | "failed";

// Brings one booking's Google event in line with the booking. Claims the booking first, so a second process can't create a duplicate event.
export async function syncBooking(id: number): Promise<{ outcome: SyncOutcome; error?: string }> {
  if (!google.isConnected()) return { outcome: "skipped", error: "Google Calendar isn't connected." };
  const claim = db.prepare("UPDATE studio_bookings SET google_dirty = 2, google_claim_at = ? WHERE id = ? AND (google_dirty = 1 OR (google_dirty = 2 AND google_claim_at < ?))").run(Date.now(), id, Date.now() - 120_000);
  if (!claim.changes) return { outcome: "skipped" }; // clean already, or another process has it
  const b = loadBooking(id), room = b ? getRoom(b.room_id) : undefined;
  const done = () => db.prepare("UPDATE studio_bookings SET google_dirty = 0 WHERE id = ? AND google_dirty = 2").run(id); // unless it changed again meanwhile
  const fail = (what: string, msg: string) => {
    db.prepare("UPDATE studio_bookings SET google_dirty = 1 WHERE id = ? AND google_dirty = 2").run(id); // stays dirty: the next tick tries again
    if (b) { writeEvent("calendar_sync_failed", id, { what, message: msg }, null); mail.alert(`google_sync_${what}_${id}`, `Calendar sync failed (${what}) for booking #${id}`, `Booking #${id}, ${b.client_name}, ${b.start_at} to ${b.end_at}\nGoogle said: ${msg}\nThe booking itself is fine in the system. It will be retried automatically.`); }
    return { outcome: "failed" as const, error: msg };
  };
  if (!b || !room) { done(); return { outcome: "skipped" }; }

  if (b.status !== "confirmed") { // cancelled: take it off the calendar
    if (b.google_event_id) {
      const r = await google.api("DELETE", `/calendars/${enc(b.google_calendar_id || google.calendarForRoom(room))}/events/${enc(b.google_event_id)}`, undefined, { sendUpdates: "all" });
      if (!r.ok && !gone(r.error.status)) return fail("delete", r.error.message); // already gone counts as done
      db.prepare("UPDATE studio_bookings SET google_event_id = NULL WHERE id = ?").run(id);
      writeEvent("calendar_event_deleted", id, {}, null);
    }
    done(); return { outcome: "ok" };
  }

  const body = eventBody(b, room.name, engineerOf(b.engineer_id));
  if (b.google_event_id) {
    const cal = b.google_calendar_id || google.calendarForRoom(room);
    const r = await google.api("PATCH", `/calendars/${enc(cal)}/events/${enc(b.google_event_id)}`, body, { sendUpdates: "all" });
    if (r.ok) { writeEvent("calendar_event_updated", id, {}, null); done(); return { outcome: "ok" }; }
    if (!gone(r.error.status)) return fail("update", r.error.message);
    db.prepare("UPDATE studio_bookings SET google_event_id = NULL WHERE id = ?").run(id); // deleted by hand: put it back
  }
  const cal = google.calendarForRoom(room);
  const r = await google.api("POST", `/calendars/${enc(cal)}/events`, body, { sendUpdates: "all" });
  if (!r.ok || !r.data.id) return fail("create", r.ok ? "Google didn't return an event." : r.error.message);
  db.prepare("UPDATE studio_bookings SET google_event_id = ?, google_calendar_id = ? WHERE id = ?").run(String(r.data.id), cal, id);
  writeEvent("calendar_event_created", id, { calendar: cal }, null);
  done(); return { outcome: "ok" };
}

// "Put on calendar now": the manual retry.
export async function pushNow(id: number): Promise<{ ok: true } | { error: string; status: number }> {
  if (!google.isConnected()) return { error: "Google Calendar isn't connected.", status: 409 };
  const b = loadBooking(id);
  if (!b) return { error: "not found", status: 404 };
  if (b.status !== "confirmed") return { error: "Only confirmed bookings go on the calendar.", status: 409 };
  db.prepare("UPDATE studio_bookings SET google_dirty = 1 WHERE id = ?").run(id);
  const r = await syncBooking(id);
  google.invalidateBusy();
  return r.outcome === "ok" ? { ok: true } : { error: r.error ?? "Couldn't reach Google Calendar.", status: 502 };
}

let sweeping = false;
// Syncs everything that needs it: what changed, what was confirmed before Google was connected, what was cancelled with an event still on the calendar.
export async function runCalendarSync(): Promise<{ synced: number; failed: number }> {
  const out = { synced: 0, failed: 0 };
  if (sweeping || !google.isConnected()) return out;
  sweeping = true;
  try {
    const now = nowLocal();
    db.prepare("UPDATE studio_bookings SET google_dirty = 1 WHERE google_dirty = 0 AND ((status = 'confirmed' AND google_event_id IS NULL AND end_at > ?) OR (status IN ('cancelled', 'abandoned') AND google_event_id IS NOT NULL))").run(now);
    db.prepare("UPDATE studio_bookings SET google_dirty = 0 WHERE google_dirty = 1 AND google_event_id IS NULL AND end_at < ?").run(addMinutes(now, -24 * 60)); // nothing to put on the calendar for a session that is long over
    const ids = (db.prepare("SELECT id FROM studio_bookings WHERE google_dirty = 1 OR (google_dirty = 2 AND google_claim_at < ?) ORDER BY start_at LIMIT 25").all(Date.now() - 120_000) as { id: number }[]).map((r) => r.id);
    for (const id of ids) { const r = await syncBooking(id); if (r.outcome === "ok") out.synced++; else if (r.outcome === "failed") out.failed++; }
    if (out.synced) google.invalidateBusy(); // our own events changed what the calendars show
  } finally { sweeping = false; }
  return out;
}
// Right after a change: don't wait for the next tick. Never throws, never blocks the caller.
export const kickCalendarSync = () => { void runCalendarSync().catch((e) => log.error("calendar sync failed", e)); };
