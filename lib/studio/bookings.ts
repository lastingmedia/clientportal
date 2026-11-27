import crypto from "node:crypto";
import { db } from "../db";
import { normEmail } from "../auth";
import { REASON_TEXT, checkSlot, engineersFreeForBooking, getRoom } from "./availability";
import { amountFor } from "./pricing";
import { getStudioSettings } from "./setup";
import { addMinutes, minutesBetween, normLocal, nowLocal } from "./time";

// Every write that claims studio or engineer time runs inside ONE write transaction (BEGIN IMMEDIATE) with an authoritative
// checkSlot() right before the INSERT/UPDATE. That's what makes "two people take the same slot, or the last free engineer, at
// the same moment: only one wins" true. SQLite allows one writer at a time across every process sharing the file, so the
// second request can't start its check until the first one's row exists. (This replaces the plugin's lock table.)
//
// Statuses: pending = a checkout holding studio and engineer until hold_expires_at; confirmed = booked;
// cancelled / abandoned hold nothing.
type Fail = { error: string; status: number; reason?: string };

const logEvent = (event: string, bookingId: number | null, detail: unknown, actor: string | null) =>
  db.prepare("INSERT INTO studio_event_log (booking_id, event, detail, actor, created_at) VALUES (?, ?, ?, ?, ?)").run(bookingId, event, detail === undefined ? null : JSON.stringify(detail), actor, Date.now());

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "");
const one = (v: unknown, max: number) => text(v, max).replace(/\s+/g, " ");
const slotFail = (reason: string): Fail => ({ error: REASON_TEXT[reason] ?? "That time isn't available.", status: 409, reason });

export type BookingInput = {
  roomId?: unknown; startAt?: unknown; endAt?: unknown; engineerId?: unknown; clientId?: unknown;
  clientName?: unknown; clientEmail?: unknown; clientPhone?: unknown; showTitle?: unknown; showDescription?: unknown; attendeeCount?: unknown; notes?: unknown;
};

// A booking entered by the team (phone booking, walk-in, internal shoot), paid outside the system. Skips the public hours and
// notice rules but still claims the studio and an engineer under the transaction like everything else.
export function createWalkin(b: BookingInput, by: string): { id: number } | Fail {
  const roomId = typeof b.roomId === "number" ? b.roomId : NaN;
  const room = getRoom(roomId);
  if (!room) return { error: "Unknown studio", status: 404 };
  const start = normLocal(b.startAt), end = normLocal(b.endAt);
  if (!start || !end) return { error: "Start and end need a date and time (YYYY-MM-DD HH:MM)", status: 400 };
  const minutes = minutesBetween(start, end);
  if (minutes <= 0) return { error: "The end must be after the start", status: 400 };
  if (minutes > 24 * 60) return { error: "A booking can be up to 24 hours", status: 400 };
  const name = one(b.clientName, 191), email = normEmail(b.clientEmail);
  if (!name) return { error: "Enter the client's name", status: 400 };
  if (!email) return { error: "Enter a valid email address for the client", status: 400 };
  const attendees = typeof b.attendeeCount === "number" && Number.isInteger(b.attendeeCount) && b.attendeeCount >= 1 && b.attendeeCount <= 500 ? b.attendeeCount : 1;
  let clientId: string | null = null;
  if (typeof b.clientId === "string" && b.clientId) {
    if (!db.prepare("SELECT 1 FROM clients WHERE id = ?").get(b.clientId)) return { error: "Unknown client", status: 404 };
    clientId = b.clientId;
  }
  const engineerId = typeof b.engineerId === "number" && Number.isInteger(b.engineerId) && b.engineerId > 0 ? b.engineerId : 0;
  const amount = amountFor(room, minutes);

  const result = db.transaction((): { id: number } | Fail => {
    const check = checkSlot(room.id, start, end, { audience: "staff", engineerId });
    if (!check.ok) return slotFail(check.reason);
    const now = Date.now();
    const r = db.prepare(
      `INSERT INTO studio_bookings (room_id, status, booking_type, start_at, end_at, engineer_id, client_id, client_name, client_email, client_phone, show_title, show_description, attendee_count, notes,
         amount_due_cents, deposit_cents, balance_charge_status, manage_token, created_by, created_at, updated_at)
       VALUES (?, 'confirmed', 'walkin', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'not_applicable', ?, ?, ?, ?)`,
    ).run(room.id, start, end, check.engineerId || null, clientId, name, email, one(b.clientPhone, 50), one(b.showTitle, 191), text(b.showDescription, 4000), attendees, text(b.notes, 4000),
      amount, amount, // settled outside the system: the deposit mirrors the full amount so nothing downstream reads a false balance due
      crypto.randomBytes(24).toString("hex"), by, now, now);
    const id = Number(r.lastInsertRowid);
    db.prepare("UPDATE studio_bookings SET google_dirty = 1 WHERE id = ?").run(id); // a confirmed booking goes on the calendar
    logEvent("walkin_created", id, { engineerId: check.engineerId }, by);
    return { id };
  }).immediate();
  return result;
}

type BookingRow = { id: number; room_id: number; status: string; start_at: string; end_at: string; engineer_id: number | null; balance_charge_status: string };
const load = (id: number) => db.prepare("SELECT id, room_id, status, start_at, end_at, engineer_id, balance_charge_status FROM studio_bookings WHERE id = ?").get(id) as BookingRow | undefined;

// Cancel a confirmed or pending booking. Says whether a refund is due under the cancellation policy (at least the cutoff
// before the start); the refund itself arrives with payments in Phase 2. `forceRefund` is the admin override.
export function cancelBooking(id: number, by: string, forceRefund?: boolean): { refundEligible: boolean; hoursUntilStart: number } | Fail {
  return db.transaction((): { refundEligible: boolean; hoursUntilStart: number } | Fail => {
    const b = load(id);
    if (!b) return { error: "not found", status: 404 };
    if (b.status !== "confirmed" && b.status !== "pending") return { error: "This booking can no longer be changed", status: 409 };
    const hours = minutesBetween(nowLocal(), b.start_at) / 60;
    const eligible = forceRefund === undefined ? hours >= getStudioSettings().cancellationCutoffHours : forceRefund;
    db.prepare("UPDATE studio_bookings SET status = 'cancelled', hold_expires_at = NULL, google_dirty = 1, updated_at = ?" + (b.balance_charge_status === "pending" ? ", balance_charge_status = 'cancelled'" : "") + " WHERE id = ?").run(Date.now(), id);
    logEvent("booking_cancelled", id, { by, refundEligible: eligible, hoursUntilStart: Math.round(hours * 10) / 10 }, by);
    return { refundEligible: eligible, hoursUntilStart: hours };
  }).immediate();
}

// Move a booking, keeping its length. Keeps the same engineer when they're free at the new time, otherwise the next free one.
export function rescheduleBooking(id: number, newStartRaw: unknown, by: string, audience: "public" | "staff" = "staff"): { engineerChanged: boolean } | Fail {
  const newStart = normLocal(newStartRaw);
  if (!newStart) return { error: "Enter the new start as a date and time (YYYY-MM-DD HH:MM)", status: 400 };
  return db.transaction((): { engineerChanged: boolean } | Fail => {
    const b = load(id);
    if (!b) return { error: "not found", status: 404 };
    if (b.status !== "confirmed") return { error: "This booking can no longer be changed", status: 409 };
    const newEnd = addMinutes(newStart, minutesBetween(b.start_at, b.end_at));
    const base = { audience, excludeBookingId: b.id } as const;
    let check = b.engineer_id ? checkSlot(b.room_id, newStart, newEnd, { ...base, engineerId: b.engineer_id }) : ({ ok: false, reason: "" } as const);
    if (!check.ok) check = checkSlot(b.room_id, newStart, newEnd, base);
    if (!check.ok) return slotFail(check.reason);
    // a balance still waiting to be charged moves with the booking (it is charged when the session ends)
    db.prepare("UPDATE studio_bookings SET start_at = ?, end_at = ?, engineer_id = ?, google_dirty = 1, engineer_conflict_at = NULL, reminder_5d_sent_at = NULL, reminder_sent_at = NULL, reminder_morning_sent_at = NULL, updated_at = ?" + (b.balance_charge_status === "pending" ? ", balance_due_at = ?" : "") + " WHERE id = ?")
      .run(...[newStart, newEnd, check.engineerId || null, Date.now(), ...(b.balance_charge_status === "pending" ? [newEnd] : []), id]);
    const changed = (b.engineer_id ?? 0) !== check.engineerId;
    logEvent("booking_rescheduled", id, { from: b.start_at, to: newStart, engineerChanged: changed }, by);
    return { engineerChanged: changed };
  }).immediate();
}

export function reassignEngineer(id: number, engineerIdRaw: unknown, by: string): typeof OK | Fail {
  const engineerId = typeof engineerIdRaw === "number" && Number.isInteger(engineerIdRaw) && engineerIdRaw > 0 ? engineerIdRaw : 0;
  if (!engineerId || !db.prepare("SELECT 1 FROM studio_engineers WHERE id = ? AND active = 1").get(engineerId)) return { error: "Choose an active engineer", status: 400 };
  return db.transaction((): typeof OK | Fail => {
    const b = load(id);
    if (!b) return { error: "not found", status: 404 };
    if (b.status !== "confirmed") return { error: "This booking can no longer be changed", status: 409 };
    const check = checkSlot(b.room_id, b.start_at, b.end_at, { audience: "staff", excludeBookingId: b.id, engineerId });
    if (!check.ok) return { error: check.reason === "engineer_busy" ? "That engineer isn't free for this session." : (REASON_TEXT[check.reason] ?? "Not available"), status: 409, reason: check.reason };
    db.prepare("UPDATE studio_bookings SET engineer_id = ?, google_dirty = 1, engineer_conflict_at = NULL, updated_at = ? WHERE id = ?").run(engineerId, Date.now(), id);
    logEvent("engineer_reassigned", id, { engineerId }, by);
    return OK;
  }).immediate();
}
const OK = { ok: true } as const;

// Checkouts abandoned before paying: close them out so they stop cluttering lists (their hold already stopped blocking the slot).
export function abandonStaleHolds(): number {
  return db.prepare("UPDATE studio_bookings SET status = 'abandoned', updated_at = ? WHERE status = 'pending' AND hold_expires_at IS NOT NULL AND hold_expires_at < ?").run(Date.now(), addMinutes(nowLocal(), -120)).changes;
}

export type BookingFull = BookingRow & {
  booking_type: string; client_id: string | null; client_name: string; client_email: string; client_phone: string; amount_due_cents: number; deposit_cents: number;
  notes: string; show_title: string; show_description: string; attendee_count: number;
  hold_expires_at: string | null; manage_token: string; google_event_id: string | null; google_calendar_id: string | null; google_dirty: number; engineer_conflict_at: number | null; stripe_customer_id: string | null; stripe_payment_intent_id: string | null; stripe_payment_method_id: string | null; balance_due_at: string | null; payment_flag: string;
};
export const loadBooking = (id: number) => db.prepare("SELECT * FROM studio_bookings WHERE id = ?").get(id) as BookingFull | undefined;
export const loadBookingByToken = (token: string) => db.prepare("SELECT * FROM studio_bookings WHERE manage_token = ?").get(token) as BookingFull | undefined;
export const writeEvent = logEvent;

// Called when the checkout payment succeeds (from the webhook). Normally the hold is still live and this just confirms. If the customer
// took longer than the hold, the slot is re-checked under the transaction; should it have been taken meanwhile this reports a
// conflict and the caller refunds the payment rather than double-booking the studio.
export function confirmPaidBooking(id: number): "confirmed" | "noop" | "conflict" {
  return db.transaction((): "confirmed" | "noop" | "conflict" => {
    const b = loadBooking(id);
    if (!b || b.status === "confirmed") return "noop";
    if (b.status !== "pending" && b.status !== "abandoned") return "conflict";
    const holdLive = !!b.hold_expires_at && b.hold_expires_at > nowLocal();
    let engineer = b.engineer_id ?? 0;
    if (!holdLive) {
      let check = checkSlot(b.room_id, b.start_at, b.end_at, { audience: "staff", excludeBookingId: b.id, engineerId: engineer });
      if (!check.ok) check = checkSlot(b.room_id, b.start_at, b.end_at, { audience: "staff", excludeBookingId: b.id });
      if (!check.ok) return "conflict";
      engineer = check.engineerId;
    }
    db.prepare("UPDATE studio_bookings SET status = 'confirmed', engineer_id = ?, hold_expires_at = NULL, google_dirty = 1, updated_at = ? WHERE id = ?").run(engineer || null, Date.now(), id);
    logEvent("booking_confirmed", id, { holdWasLive: holdLive }, null);
    return "confirmed";
  }).immediate();
}

// ---- reading ------------------------------------------------------------------------------------------------------------
export type BookingView = {
  id: number; roomId: number; roomName: string; status: string; type: string; startAt: string; endAt: string; engineerId: number | null; engineerName: string | null;
  clientId: string | null; clientName: string; clientEmail: string; clientPhone: string; showTitle: string; attendeeCount: number; notes: string;
  amountDueCents: number; depositCents: number; holdExpiresAt: string | null; createdAt: number;
  holdExpired?: boolean; // a pending checkout whose hold has run out: it no longer blocks the slot
  paymentFlag: string; // balance_unpaid | charge_unpaid | ''
  engineerConflict?: boolean; // the engineer's own calendar clashes with this session
  onCalendar?: boolean;       // the booking has an event on Google Calendar
  paidCents?: number; refundedCents?: number; // filled in by checkout.ts (the ledger lives there)
};
const withHold = (b: BookingView): BookingView => ({ ...b, engineerConflict: !!b.engineerConflict, onCalendar: !!b.onCalendar, holdExpired: b.status === "pending" && !!b.holdExpiresAt && b.holdExpiresAt <= nowLocal() });
const COLS = `b.id, b.room_id AS roomId, r.name AS roomName, b.status, b.booking_type AS type, b.start_at AS startAt, b.end_at AS endAt, b.engineer_id AS engineerId, e.name AS engineerName,
  b.client_id AS clientId, b.client_name AS clientName, b.client_email AS clientEmail, b.client_phone AS clientPhone, b.show_title AS showTitle, b.attendee_count AS attendeeCount, b.notes,
  b.amount_due_cents AS amountDueCents, b.deposit_cents AS depositCents, b.hold_expires_at AS holdExpiresAt, b.created_at AS createdAt, b.payment_flag AS paymentFlag, b.engineer_conflict_at IS NOT NULL AS engineerConflict, b.google_event_id IS NOT NULL AS onCalendar`;
const FROM = "FROM studio_bookings b JOIN studio_rooms r ON r.id = b.room_id LEFT JOIN studio_engineers e ON e.id = b.engineer_id";

export function listBookings(o: { from?: string; to?: string; roomId?: number; includeClosed?: boolean; unpaid?: boolean } = {}): BookingView[] {
  const where: string[] = [], args: (string | number)[] = [];
  // Unpaid: every live booking with money still owed, whatever its date (a flagged balance or a failed charge)
  if (o.unpaid) {
    where.push("(b.payment_flag != '' OR EXISTS (SELECT 1 FROM studio_charges c WHERE c.booking_id = b.id AND c.status = 'failed'))", "b.status = 'confirmed'");
    if (o.roomId) { where.push("b.room_id = ?"); args.push(o.roomId); }
    return (db.prepare(`SELECT ${COLS} ${FROM} WHERE ${where.join(" AND ")} ORDER BY b.start_at DESC LIMIT 500`).all(...args) as BookingView[]).map(withHold);
  }
  if (o.from) { where.push("b.end_at > ?"); args.push(`${o.from} 00:00:00`); }
  if (o.to) { where.push("b.start_at < ?"); args.push(`${o.to} 23:59:59`); }
  if (o.roomId) { where.push("b.room_id = ?"); args.push(o.roomId); }
  if (!o.includeClosed) where.push("b.status IN ('confirmed', 'pending')");
  return (db.prepare(`SELECT ${COLS} ${FROM} ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY b.start_at LIMIT 500`).all(...args) as BookingView[]).map(withHold);
}
export const getBookingView = (id: number) => { const b = db.prepare(`SELECT ${COLS} ${FROM} WHERE b.id = ?`).get(id) as BookingView | undefined; return b && withHold(b); };
export const freeEngineerIds = (id: number): number[] => { const b = load(id); return b ? engineersFreeForBooking({ id: b.id, room_id: b.room_id, start_at: b.start_at, end_at: b.end_at }) : []; };
