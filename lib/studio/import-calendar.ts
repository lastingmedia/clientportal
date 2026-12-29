import crypto from "crypto";
import { db } from "../db";
import { calendarForRoom, type CalendarEvent } from "./google";

// A session added to a studio calendar by hand becomes a team booking record, so it gets the same details page, Move and Cancel as any other
// booking. The event already exists on Google, so this only writes the database row (unlike createWalkin, which also puts a new event on the calendar).
// Events that are already linked to a booking are skipped, and all-day events are left alone (they have no start or end hour).
export function importHandMadeEvents(events: CalendarEvent[]): number {
  const linked = new Set((db.prepare("SELECT google_event_id AS id FROM studio_bookings WHERE google_event_id IS NOT NULL").all() as { id: string }[]).map((r) => r.id));
  const roomByCalendar = new Map<string, { id: number; name: string }>();
  for (const r of db.prepare("SELECT id, name, google_calendar_id FROM studio_rooms WHERE active = 1").all() as { id: number; name: string; google_calendar_id: string | null }[]) {
    const cal = calendarForRoom(r);
    if (cal && !roomByCalendar.has(cal)) roomByCalendar.set(cal, { id: r.id, name: r.name });
  }
  // every client contact's email, to tie an event to its client
  const clientByEmail = new Map<string, { id: string; name: string }>();
  for (const r of db.prepare("SELECT cm.email AS email, c.id AS id, c.name AS name FROM client_members cm JOIN clients c ON c.id = cm.client_id WHERE c.archived = 0 AND c.internal = 0").all() as { email: string; id: string; name: string }[]) {
    clientByEmail.set(r.email.trim().toLowerCase(), { id: r.id, name: r.name });
  }
  const insert = db.prepare(
    `INSERT INTO studio_bookings (room_id, status, booking_type, start_at, end_at, client_id, client_name, client_email, client_phone, show_title, show_description, attendee_count, notes,
       amount_due_cents, deposit_cents, balance_charge_status, manage_token, created_by, created_at, updated_at, google_event_id, google_calendar_id, google_dirty)
     VALUES (?, 'confirmed', 'walkin', ?, ?, ?, ?, ?, '', '', '', 1, '', 0, 0, 'not_applicable', ?, 'calendar', ?, ?, ?, ?, 0)`,
  );
  let added = 0;
  const now = Date.now();
  db.transaction(() => {
    for (const e of events) {
      if (e.allDay || !e.eventId || linked.has(e.eventId) || e.end <= e.start) continue;
      const room = roomByCalendar.get(e.calendarId);
      if (!room) continue;
      const matched = e.attendees.map((a) => clientByEmail.get(a)).find(Boolean);
      const email = e.attendees[0] ?? "";
      // the client is the contact's client when an invitee is one; otherwise the event's own title
      const name = matched?.name ?? (e.summary || room.name);
      insert.run(room.id, e.start, e.end, matched?.id ?? null, name, email, crypto.randomBytes(24).toString("hex"), now, now, e.eventId, e.calendarId);
      linked.add(e.eventId);
      added++;
    }
  })();
  return added;
}
