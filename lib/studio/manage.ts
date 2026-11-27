import { db } from "../db";
import { adminEmails } from "../auth";
import { baseUrl } from "../notify";
import { getSetting } from "../settings";
import { REASON_TEXT, getRoom, getSlots, nextAvailableDate } from "./availability";
import { loadBookingByToken, rescheduleBooking, type BookingFull } from "./bookings";
import { chargesFor, describe } from "./charges";
import { cancelAndRefund } from "./checkout";
import { buildIcs, googleCalendarUrl } from "./ics";
import * as mail from "./mail";
import { getStudioSettings } from "./setup";
import { addDays, addMinutes, minutesBetween, normDate, nowLocal, todayLocal } from "./time";

// Customer self-service by the booking's private link (its manage token: a bearer credential, never the booking id). Only bookings made online
// can be changed here; the team's own bookings are managed by the team. Ported from the plugin's manage-booking and confirmation pages.
type Fail = { error: string; status: number; reason?: string };
const FAR = "9999";

export const studioAddress = () => (getSetting("studio_address") ?? "").trim();
// Whoever the calendar file says organized the session: the studio's sending address, else the first admin.
const organizerEmail = () => /<([^>]+)>/.exec(process.env.MAIL_FROM ?? "")?.[1] ?? (/^[^\s@<>]+@[^\s@<>]+$/.test((process.env.MAIL_FROM ?? "").trim()) ? process.env.MAIL_FROM!.trim() : adminEmails()[0] ?? "studio@example.com");

const hoursUntil = (b: { start_at: string }) => minutesBetween(nowLocal(), b.start_at) / 60;
const manageable = (b: BookingFull) => b.booking_type === "public" && b.status === "confirmed" && hoursUntil(b) > 0;

export type ManageView = {
  status: string; roomName: string; startAt: string; endAt: string; hours: number;
  totalCents: number; paidCents: number; refundedCents: number; balanceCents: number; balanceDueAt: string | null; balanceStatus: string; paymentNeeded: boolean;
  payments: { label: string; amountCents: number; refundedCents: number; status: "paid" | "unpaid" | "processing"; payUrl: string | null }[];
  canModify: boolean; canReschedule: boolean; cutoffHours: number; reason: string; studioAddress: string;
  googleCalendarUrl: string; icsUrl: string; waitingForPayment: boolean;
};

// Everything the page shows. Never includes the booking id, the customer's email or phone, or anyone else's details.
export function manageView(token: unknown): ManageView | null {
  const b = typeof token === "string" && token.length >= 20 && token.length <= 100 ? loadBookingByToken(token) : undefined;
  if (!b) return null;
  const room = getRoom(b.room_id), cutoff = getStudioSettings().cancellationCutoffHours;
  const charges = chargesFor(b.id), until = hoursUntil(b), can = manageable(b);
  const paid = charges.filter((c) => c.status === "succeeded").reduce((t, c) => t + c.amount_cents, 0);
  const canReschedule = can && until >= cutoff;
  return {
    status: b.status, roomName: room?.name ?? "", startAt: b.start_at, endAt: b.end_at, hours: minutesBetween(b.start_at, b.end_at) / 60,
    totalCents: b.amount_due_cents, paidCents: paid, refundedCents: charges.reduce((t, c) => t + c.refunded_cents, 0),
    balanceCents: Math.max(0, b.amount_due_cents - b.deposit_cents), balanceDueAt: b.balance_charge_status === "pending" ? b.balance_due_at : null, balanceStatus: b.balance_charge_status, paymentNeeded: !!b.payment_flag,
    payments: charges.filter((c) => c.status !== "cancelled" && !(c.status === "pending" && b.status === "pending")).map((c) => ({
      label: describe(c), amountCents: c.amount_cents, refundedCents: c.refunded_cents,
      status: c.status === "succeeded" ? "paid" as const : c.status === "failed" ? "unpaid" as const : "processing" as const,
      payUrl: c.status === "failed" && b.status !== "cancelled" ? c.payment_link_url : null, // a way to pay is only offered for a charge that actually needs paying
    })),
    canModify: can, canReschedule, cutoffHours: cutoff,
    reason: b.booking_type !== "public" ? "This booking was made by our team, so changes go through them." : b.status !== "confirmed" ? "" : until <= 0 ? "This session has started, so it can't be changed here." : !canReschedule ? `Rescheduling needs at least ${cutoff} hours' notice. You can still cancel, or contact us.` : "",
    studioAddress: studioAddress(),
    googleCalendarUrl: googleCalendarUrl({ start: b.start_at, end: b.end_at, title: `${room?.name ?? "Studio"}, Lasting Media Studio session`, details: `Manage this booking: ${baseUrl() ?? ""}/booking/${token}`, location: studioAddress() || "Lasting Media Studio" }),
    icsUrl: `/api/booking/${token}/ics`, waitingForPayment: b.status === "pending",
  };
}

export function icsFor(token: unknown): { body: string; filename: string } | null {
  const b = typeof token === "string" && token.length >= 20 && token.length <= 100 ? loadBookingByToken(token) : undefined;
  if (!b || b.status !== "confirmed") return null;
  const room = getRoom(b.room_id), host = (() => { try { return new URL(baseUrl() ?? "http://localhost").host; } catch { return "localhost"; } })();
  return {
    filename: `lasting-media-studio-${b.start_at.slice(0, 10)}.ics`,
    body: buildIcs({ uid: `${b.manage_token}@${host}`, start: b.start_at, end: b.end_at, summary: `${room?.name ?? "Studio"} — Lasting Media Studio Session`, description: b.notes || `Booked room: ${room?.name ?? ""}`, location: studioAddress() || "Lasting Media Studio", organizerEmail: organizerEmail(), attendeeName: b.client_name, attendeeEmail: b.client_email }),
  };
}

// Times this customer could move to: the booking's OWN length (the plugin once offered the studio's increment, which silently shortened multi-hour bookings), the
// studio's public rules, and the booking itself counts as free so its own slot is on offer.
export function customerSlots(token: unknown, fromRaw: string | null, toRaw: string | null): { slots: string[]; nextAvailable: string } | Fail {
  const b = typeof token === "string" ? loadBookingByToken(token) : undefined;
  if (!b || !manageable(b)) return { error: "This booking can no longer be changed here.", status: 409 };
  const from = fromRaw ? normDate(fromRaw) : todayLocal(), to = toRaw ? normDate(toRaw) : from && addDays(from, 20);
  if (!from || !to) return { error: "Dates look like 2026-12-31", status: 400 };
  const args = { audience: "public" as const, excludeBookingId: b.id, durationMinutes: minutesBetween(b.start_at, b.end_at) };
  const slots = getSlots(b.room_id, from, to < addDays(from, 31) ? to : addDays(from, 31), args).map((s) => s.start);
  return { slots, nextAvailable: slots.length ? "" : nextAvailableDate(b.room_id, addDays(to, 1), args) };
}

const stale = (b: BookingFull | undefined): Fail | null =>
  !b || !manageable(b) ? { error: "This booking can no longer be changed here. Please contact us if you need help.", status: 409 } : null;

export function customerReschedule(token: unknown, startRaw: unknown): { startAt: string; endAt: string } | Fail {
  const b = typeof token === "string" ? loadBookingByToken(token) : undefined;
  const bad = stale(b);
  if (bad || !b) return bad!;
  const cutoff = getStudioSettings().cancellationCutoffHours;
  if (hoursUntil(b) < cutoff) return { error: `Rescheduling needs at least ${cutoff} hours' notice. Please contact us.`, status: 409, reason: "reschedule_too_late" };
  const r = rescheduleBooking(b.id, startRaw, "customer", "public"); // re-checks the studio and an engineer under the write transaction, and moves the pending balance charge with it
  if ("error" in r) return { error: r.status === 409 && r.reason ? (REASON_TEXT[r.reason] ?? r.error) + " Please pick another." : r.error, status: r.status, reason: r.reason };
  const after = loadBookingByToken(token as string)!;
  mail.rescheduled(b.id, b.start_at, b.end_at);
  return { startAt: after.start_at, endAt: after.end_at };
}

export async function customerCancel(token: unknown): Promise<{ refundedCents: number; refundEligible: boolean } | Fail> {
  const b = typeof token === "string" ? loadBookingByToken(token) : undefined;
  const bad = stale(b);
  if (bad || !b) return bad!;
  const r = await cancelAndRefund(b.id, "customer"); // the same path as the team's: refund under the policy, an unpaid balance dropped, emails, the calendar event removed
  if ("error" in r) return r;
  mail.customerCancelled(b.id, r.refundedCents);
  return { refundedCents: r.refundedCents, refundEligible: r.refundEligible };
}
export { addMinutes };
