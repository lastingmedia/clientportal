import { guard, json } from "@/lib/guard";
import { freeEngineerIds, reassignEngineer, rescheduleBooking } from "@/lib/studio/bookings";
import { chargesFor, describe } from "@/lib/studio/charges";
import { refreshBusy } from "@/lib/studio/google";
import { kickCalendarSync, pushNow } from "@/lib/studio/sync";
import { bookingWithPayments, cancelAndRefund } from "@/lib/studio/checkout";
import { verifyBookingPayment } from "@/lib/studio/charges";
import { loadBooking } from "@/lib/studio/bookings";
import { bookingDetail } from "@/lib/studio/detail";
import * as mail from "@/lib/studio/mail";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const g = await guard(req, { admin: true });
  if ("error" in g) return g.error;
  const b = bookingWithPayments(id);
  return b ? json({ ...b, detail: bookingDetail(id), freeEngineerIds: freeEngineerIds(id), charges: chargesFor(id).map((c) => ({ id: c.id, type: c.charge_type, description: describe(c), amountCents: c.amount_cents, status: c.status, refundedCents: c.refunded_cents, paidVia: c.paid_via, failureMessage: c.failure_message, paymentLinkUrl: c.payment_link_url, remindersSent: c.reminders_sent })) }) : json({ error: "not found" }, 404);
}

// { action: "cancel", forceRefund? } | { action: "reschedule", startAt } | { action: "reassign", engineerId }
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const g = await guard(req, { write: true, admin: true });
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => ({}));
  const by = g.user.email;
  await refreshBusy();
  let r: { error: string; status: number; reason?: string } | object;
  if (b?.action === "cancel") r = await cancelAndRefund(id, by, typeof b.forceRefund === "boolean" ? b.forceRefund : undefined);
  else if (b?.action === "reschedule") r = rescheduleBooking(id, b.startAt, by, "staff");
  else if (b?.action === "reassign") r = reassignEngineer(id, b.engineerId, by);
  else if (b?.action === "resend_confirmation") {
    const row = loadBooking(id);
    if (!row || row.status !== "confirmed" || !row.client_email) return json({ error: "Only a confirmed booking with an email address can be re-sent." }, 409);
    mail.bookingConfirmed(id, null, true); return json({ ok: true, sentTo: row.client_email });
  } else if (b?.action === "verify_payment") { const v = await verifyBookingPayment(id, by); if (!v.ok) return json({ error: v.error }, 409); return json({ ...bookingWithPayments(id), result: v }); }
  else if (b?.action === "push_calendar") { const p = await pushNow(id); if ("error" in p) return json({ error: p.error }, p.status); r = p; }
  else return json({ error: "action must be cancel, reschedule, reassign, push_calendar, resend_confirmation or verify_payment" }, 400);
  if ("error" in r) return json({ error: r.error, reason: "reason" in r ? r.reason : undefined }, r.status);
  kickCalendarSync();
  return json({ ...bookingWithPayments(id), result: r });
}
