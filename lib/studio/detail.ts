import { db } from "../db";
import { baseUrl } from "../notify";

// Everything the team sees when they open a booking: the customer's details and answers, the consent record, imported details, and the history log.
export type BookingDetail = {
  clientEmail: string; clientPhone: string; showTitle: string; showDescription: string; attendeeCount: number; notes: string; type: string;
  studioLook: string; shootType: string; deliverables: string; consent: { at: number | null; ip: string; version: string };
  balanceDueAt: string | null; balanceStatus: string; manageUrl: string; imported: Record<string, unknown> | null;
  history: { at: number; event: string; actor: string; summary: string }[];
};

const LABELS: Record<string, string> = {
  booking_created: "Booking created", walkin_created: "Booked by the team", booking_confirmed: "Confirmed", booking_cancelled: "Cancelled", booking_rescheduled: "Moved", engineer_reassigned: "Engineer changed",
  charge_created: "Charge created", charge_succeeded: "Payment received", charge_failed: "Payment failed", charge_reminder_sent: "Payment reminder sent", charge_escalated: "Escalated to the team", charge_voided: "Charge voided",
  charge_refunded: "Refunded", payment_link_resent: "Payment link re-sent", payment_verified: "Payment checked with Stripe", paid_after_hold_conflict: "Paid after the hold ran out; refunded", legacy_orphan_charge: "Charge from the old system (booking deleted)",
  closeout_charged: "Session closed out", google_synced: "Calendar updated", studio_paused: "Studio paused", studio_live: "Studio went live",
};
const human = (e: string) => LABELS[e] ?? e.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const SKIP = new Set(["room"]);
function summarize(detail: string | null): string {
  if (!detail) return "";
  try {
    const d = JSON.parse(detail);
    if (!d || typeof d !== "object") return String(d).slice(0, 160);
    return Object.entries(d as Record<string, unknown>).filter(([k, v]) => !SKIP.has(k) && v !== null && v !== "" && typeof v !== "object")
      .map(([k, v]) => `${k.replace(/([A-Z])/g, " $1").toLowerCase()}: ${k.toLowerCase().endsWith("cents") ? `$${(Number(v) / 100).toFixed(2)}` : String(v)}`).join(", ").slice(0, 200);
  } catch { return detail.slice(0, 160); }
}

export function bookingDetail(id: number): BookingDetail | null {
  const r = db.prepare("SELECT client_email, client_phone, show_title, show_description, attendee_count, notes, booking_type, studio_look, shoot_type, deliverables, consent_at, consent_ip, consent_version, balance_due_at, balance_charge_status, manage_token, legacy FROM studio_bookings WHERE id = ?").get(id) as Record<string, string | number | null> | undefined;
  if (!r) return null;
  let imported: Record<string, unknown> | null = null;
  try { imported = r.legacy ? JSON.parse(String(r.legacy)) : null; } catch { imported = null; }
  const events = db.prepare("SELECT event, detail, actor, created_at FROM studio_event_log WHERE booking_id = ? ORDER BY id DESC LIMIT 200").all(id) as { event: string; detail: string | null; actor: string | null; created_at: number }[];
  return {
    clientEmail: String(r.client_email), clientPhone: String(r.client_phone ?? ""), showTitle: String(r.show_title ?? ""), showDescription: String(r.show_description ?? ""), attendeeCount: Number(r.attendee_count) || 1, notes: String(r.notes ?? ""), type: String(r.booking_type),
    studioLook: String(r.studio_look ?? ""), shootType: String(r.shoot_type ?? ""), deliverables: String(r.deliverables ?? ""),
    consent: { at: (r.consent_at as number | null) ?? null, ip: String(r.consent_ip ?? ""), version: String(r.consent_version ?? "") },
    balanceDueAt: (r.balance_due_at as string | null) ?? null, balanceStatus: String(r.balance_charge_status), manageUrl: `${baseUrl() ?? ""}/booking/${r.manage_token}`, imported,
    history: events.map((e) => ({ at: e.created_at, event: human(e.event), actor: e.actor ?? "", summary: summarize(e.detail) })),
  };
}
