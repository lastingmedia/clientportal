import crypto from "node:crypto";
import { db } from "../db";
import { normEmail } from "../auth";
import { log } from "../log";
import { REASON_TEXT, checkSlot, getRoom, type Room } from "./availability";
import { cancelBooking, getBookingView, listBookings, loadBooking, loadBookingByToken, writeEvent, type BookingView } from "./bookings";
import { chargesFor, createCharge, paymentSummary, refund, voidCharge } from "./charges";
import { refreshBusy } from "./google";
import * as mail from "./mail";
import { consentText, consentTextFull } from "./policy";
import { checkLook } from "./looks";
import { rateForDuration } from "./pricing";
import { getStudioSettings } from "./setup";
import * as stripe from "./stripe";
import { addMinutes, normLocal, nowLocal } from "./time";
import { googleCalendarUrl } from "./ics";
import { baseUrl } from "../notify";
import { getSetting } from "../settings";

type Fail = { error: string; status: number; reason?: string };
const one = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const area = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "");
export const MIN_HOURS = 1, MAX_HOURS = 8;

export const publicRooms = () => db.prepare("SELECT * FROM studio_rooms WHERE active = 1 AND public_bookable = 1 ORDER BY sort_order, name COLLATE NOCASE").all() as (Room & { description: string; slug: string })[];

// Deposit now, the remaining balance charged to the saved card when the session ends (balance_due_at = the booked end). A studio whose
// deposit is 100% is paid in full at checkout, no split.
export function checkoutSplit(room: Pick<Room, "deposit_percent">, endAt: string, amountDue: number) {
  const deposit = Math.round((amountDue * room.deposit_percent) / 100);
  return deposit >= amountDue ? { type: "full" as const, depositCents: amountDue, balanceDueAt: null } : { type: "deposit" as const, depositCents: deposit, balanceDueAt: endAt };
}

export type CheckoutInput = { studioLook?: unknown; roomId?: unknown; startAt?: unknown; durationHours?: unknown; clientName?: unknown; clientEmail?: unknown; clientPhone?: unknown; notes?: unknown; showTitle?: unknown; showDescription?: unknown; attendeeCount?: unknown; consent?: unknown };

// Holds the slot, then starts payment. The server is authoritative on price: the page only ever shows a
// preview of the same tiered calculation, and never sends an amount.
export async function createPublicCheckout(b: CheckoutInput, ip: string): Promise<{ clientSecret: string; manageToken: string; amountCents: number; paidInFull: boolean } | Fail> {
  if (!stripe.isPublishableConfigured()) return { error: "Online payment is not set up yet. Please contact us directly.", status: 503 };
  const room = publicRooms().find((r) => r.id === b.roomId) ?? (b.roomId === undefined ? publicRooms()[0] : undefined);
  if (!room) return { error: "Booking is temporarily unavailable. Please contact us directly.", status: 404 };
  const start = normLocal(b.startAt), name = one(b.clientName, 191), email = normEmail(b.clientEmail);
  if (!start || !name || !email) return { error: "Your name, a valid email and a time are required.", status: 400 };
  const attendees = typeof b.attendeeCount === "number" && Number.isInteger(b.attendeeCount) ? b.attendeeCount : 0;
  if (attendees < 1 || attendees > 500) return { error: "Please tell us how many people will be attending.", status: 400 };
  const title = one(b.showTitle, 191), description = area(b.showDescription, 4000);
  if (!title || !description) return { error: "A show or project title and a description are required.", status: 400 };
  const hours = b.durationHours;
  if (typeof hours !== "number" || !Number.isInteger(hours) || hours < MIN_HOURS || hours > MAX_HOURS) return { error: `Please choose a booking length between ${MIN_HOURS} and ${MAX_HOURS} hours.`, status: 400 };
  if (b.consent !== true) return { error: "Please tick the box authorizing the balance and any overtime or add-on charges.", status: 400 };
  const look = checkLook(b.studioLook);
  if (!look.ok) return { error: look.error, status: 400 };

  const end = addMinutes(start, hours * 60);
  const rate = rateForDuration(room, hours);
  if (rate <= 0) return { error: "That booking length isn't available yet. Please contact us directly.", status: 503 };
  const amount = Math.round(rate * hours);
  const split = checkoutSplit(room, end, amount);
  const holdMinutes = Math.max(5, getStudioSettings().holdMinutes);

  await refreshBusy(); // the slot check inside the transaction reads the cached free/busy
  const replaced: number[] = [];
  const held = db.transaction((): { bookingId: number; chargeId: number; token: string } | Fail => {
    // The same customer trying the same time again (after going back, or a reload) replaces their own unpaid hold, rather than being blocked by it
    const own = db.prepare("SELECT id FROM studio_bookings WHERE room_id = ? AND client_email = ? AND booking_type = 'public' AND status = 'pending' AND hold_expires_at > ? AND start_at < ? AND end_at > ?")
      .all(room.id, email, nowLocal(), end, start) as { id: number }[];
    for (const o of own) { markAbandoned(o.id, "retried"); replaced.push(o.id); }
    const check = checkSlot(room.id, start, end, { audience: "public" });
    if (!check.ok) return { error: "That time is no longer available. Please pick another.", status: 409, reason: check.reason };
    const token = crypto.randomBytes(24).toString("hex"), now = Date.now();
    const r = db.prepare(
      `INSERT INTO studio_bookings (room_id, status, booking_type, start_at, end_at, client_name, client_email, client_phone, show_title, show_description, attendee_count, notes,
         amount_due_cents, deposit_cents, balance_charge_status, balance_due_at, consent_at, consent_ip, consent_version, manage_token, hold_expires_at, created_at, updated_at, studio_look)
       VALUES (?, 'pending', 'public', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(room.id, start, end, name, email, one(b.clientPhone, 50), title, description, attendees, area(b.notes, 4000), amount, split.depositCents,
      split.type === "deposit" ? "pending" : "not_applicable", split.balanceDueAt, now, ip.slice(0, 64), consentVersion(), token, addMinutes(nowLocal(), holdMinutes), now, now, look.look);
    const bookingId = Number(r.lastInsertRowid);
    const chargeId = createCharge(bookingId, split.type, `checkout:${bookingId}`, split.depositCents, [{ kind: split.type, name: `${room.name}, ${hours} hr ${split.type === "full" ? "session" : `session deposit (${room.deposit_percent}%)`}`, qty: 1, unit_cents: split.depositCents, amount_cents: split.depositCents }]);
    writeEvent("public_checkout_started", bookingId, { split: split.type }, null);
    return { bookingId, chargeId, token };
  }).immediate();
  await closeOutCheckouts(replaced);
  if ("error" in held) return held;

  const undo = () => { db.prepare("DELETE FROM studio_charges WHERE booking_id = ?").run(held.bookingId); db.prepare("DELETE FROM studio_bookings WHERE id = ?").run(held.bookingId); };
  const mode = stripe.pinnedMode(held.bookingId);
  const cust = await stripe.findOrCreateCustomer(email, name, mode);
  const customerId = cust.ok ? String(cust.data.id ?? "") : "";
  const label = `${room.name}, ${split.type === "full" ? "paid in full" : "deposit"}, ${start.slice(0, 16)}`;
  const pi = customerId ? await stripe.createCheckoutPaymentIntent({ amountCents: split.depositCents, customerId, description: label, chargeId: held.chargeId, mode, meta: stripe.metadata({ bookingId: held.bookingId, chargeId: held.chargeId, chargeType: split.type, bookingType: "public", startAt: start, clientName: name, description: label }) }) : cust;
  const secret = pi.ok ? String(pi.data.client_secret ?? "") : "";
  if (!pi.ok || !secret) {
    undo();
    mail.alert("checkout_start_failed", "Could not start a checkout payment", pi.ok ? "Stripe returned no client_secret." : pi.error.message);
    return { error: "We couldn't start payment for that booking. Please try again.", status: 502 };
  }
  db.prepare("UPDATE studio_bookings SET stripe_customer_id = ?, stripe_payment_intent_id = ?, updated_at = ? WHERE id = ?").run(customerId, String(pi.data.id), Date.now(), held.bookingId);
  db.prepare("UPDATE studio_charges SET stripe_payment_intent_id = ?, updated_at = ? WHERE id = ?").run(String(pi.data.id), Date.now(), held.chargeId);
  return { clientSecret: secret, manageToken: held.token, amountCents: split.depositCents, paidInFull: split.type === "full" };
}

// An unpaid checkout is over: its hold stops blocking the time at once, its card payment is cancelled, and its charge is voided.
function markAbandoned(id: number, reason: string) {
  db.prepare("UPDATE studio_bookings SET status = 'abandoned', hold_expires_at = NULL, updated_at = ? WHERE id = ? AND status = 'pending'").run(Date.now(), id);
  writeEvent("checkout_released", id, { reason }, null);
}
async function closeOutCheckouts(ids: number[]) {
  for (const id of ids) {
    for (const c of chargesFor(id)) if (c.status === "pending") await voidCharge(c.id, "checkout ended");
    const pi = (db.prepare("SELECT stripe_payment_intent_id AS pi FROM studio_bookings WHERE id = ?").get(id) as { pi: string | null } | undefined)?.pi;
    if (pi) await stripe.request("POST", `/payment_intents/${encodeURIComponent(pi)}/cancel`, {}, "", stripe.pinnedMode(id)); // fails harmlessly if the payment already went through
  }
}

// The customer left the payment step on purpose ("Start over"): release the hold now instead of waiting for it to run out.
export async function releaseCheckout(token: unknown): Promise<boolean> {
  if (typeof token !== "string" || token.length < 20 || token.length > 100) return false;
  const b = loadBookingByToken(token);
  if (!b || b.status !== "pending" || b.booking_type !== "public") return false;
  markAbandoned(b.id, "customer started over");
  await closeOutCheckouts([b.id]);
  return true;
}

export const consentVersion = () => (db.prepare("SELECT value FROM settings WHERE key = 'studio_consent_version'").get() as { value: string } | undefined)?.value || "2026-10-20";
export const consentFor = (room: Pick<Room, "deposit_percent">) => (room.deposit_percent >= 100 ? consentTextFull() : consentText());

// What the checkout page polls after the card is confirmed: the booking's token is the credential, and it never exposes the booking id.
export type BookedStatus = { status: string; confirmed: boolean; holdLive: boolean; roomName: string; startAt: string; endAt: string; manageUrl?: string; showTitle?: string; address?: string; googleCalendarUrl?: string; paidCents?: number; totalCents?: number; balanceCents?: number };
export function statusByToken(token: unknown): BookedStatus | null {
  if (typeof token !== "string" || token.length < 20 || token.length > 100) return null;
  const b = loadBookingByToken(token);
  if (!b) return null;
  const room = getRoom(b.room_id)?.name ?? "", address = (getSetting("studio_address") ?? "").trim();
  return {
    status: b.status, confirmed: b.status === "confirmed", holdLive: b.status === "pending" && !!b.hold_expires_at && b.hold_expires_at > nowLocal(), roomName: room, startAt: b.start_at, endAt: b.end_at,
    ...(b.status === "confirmed" ? {
      manageUrl: `/booking/${token}`, showTitle: b.show_title, address,
      googleCalendarUrl: googleCalendarUrl({ start: b.start_at, end: b.end_at, title: `${room}, Lasting Media Studio session`, details: `Manage this booking: ${baseUrl() ?? ""}/booking/${token}`, location: address }),
      paidCents: paymentSummary(b.id).paidCents, totalCents: b.amount_due_cents, balanceCents: Math.max(0, b.amount_due_cents - b.deposit_cents),
    } : {}),
  };
}

// Cancels, voids an unpaid balance, and refunds what was paid for the session when the policy allows (at least the cutoff before the
// start). `forceRefund` is the admin override. Overtime and add-on charges are never refunded here.
export async function cancelAndRefund(id: number, by: string, forceRefund?: boolean): Promise<{ refundEligible: boolean; hoursUntilStart: number; refundedCents: number; refundErrors: string[] } | Fail> {
  const r = cancelBooking(id, by, forceRefund);
  if ("error" in r) return r;
  let refunded = 0;
  const errors: string[] = [];
  for (const c of chargesFor(id)) {
    if (c.charge_type === "balance" && (c.status === "pending" || c.status === "failed")) await voidCharge(c.id, "booking cancelled");
    if (r.refundEligible && c.status === "succeeded" && ["deposit", "full", "balance"].includes(c.charge_type)) {
      const x = await refund(c.id);
      if (x.ok) refunded += x.amount; else errors.push(x.error);
    }
  }
  if (errors.length) { log.error("refund failed on cancellation", { id, errors }); mail.alert(`refund_failed_${id}`, "Refund failed on cancellation", `Booking #${id}: ${errors.join("; ")}\nThe booking IS cancelled; the refund needs to be done by hand in Stripe.`); }
  mail.cancelled(id, refunded, r.refundEligible);
  return { ...r, refundedCents: refunded, refundErrors: errors };
}

export const withPayments = (views: BookingView[]): BookingView[] => views.map((v) => ({ ...v, ...paymentSummary(v.id) }));
export const listBookingsWithPayments = (o: Parameters<typeof listBookings>[0] = {}) => withPayments(listBookings(o));
export const bookingWithPayments = (id: number) => { const v = getBookingView(id); return v && withPayments([v])[0]; };

// Everything booked for one client (linked to it, or booked by one of its people), newest first. Team view.
export function bookingsForClient(clientId: string): BookingView[] {
  const ids = (db.prepare(`SELECT b.id FROM studio_bookings b WHERE b.status IN ('confirmed', 'cancelled') AND (b.client_id = ? OR b.client_email IN (SELECT email FROM client_members WHERE client_id = ?)) ORDER BY b.start_at DESC LIMIT 100`).all(clientId, clientId) as { id: number }[]).map((r) => r.id);
  return withPayments(ids.map((id) => getBookingView(id)).filter((v): v is BookingView => !!v));
}

// A signed-in customer's own bookings, newest first.
export function bookingsForCustomer(email: string): BookingView[] {
  const ids = (db.prepare(`SELECT b.id FROM studio_bookings b WHERE b.status IN ('confirmed', 'cancelled') AND (b.client_email = ? OR b.client_id IN (SELECT client_id FROM client_members WHERE email = ?)) ORDER BY b.start_at DESC LIMIT 100`).all(email, email) as { id: number }[]).map((r) => r.id);
  return withPayments(ids.map((id) => getBookingView(id)).filter((v): v is BookingView => !!v));
}
export { loadBooking };
