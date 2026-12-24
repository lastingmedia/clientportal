import { db } from "../db";
import { log } from "../log";
import { confirmPaidBooking, loadBooking, writeEvent, type BookingFull } from "./bookings";
import { getRoom } from "./availability";
import { ensureCustomer } from "./customers";
import { refreshBusy } from "./google";
import * as mail from "./mail";
import { dollars } from "./pricing";
import { getStudioSettings } from "./setup";
import * as stripe from "./stripe";
import { nowLocal } from "./time";

// The money ledger, ported from the plugin's LMB_Charges: one studio_charges row per Stripe PaymentIntent.
//   deposit  checkout payment when a balance will follow      full   checkout payment when nothing follows (100% deposit)
//   balance  remaining balance, charged off-session when the session ends
//   overage / addon / custom   close-out charges (Phase 2b)
// Status: pending (row exists, not sent to Stripe) -> processing (sent, waiting for the webhook) -> succeeded | failed (the customer
// has a payment link and gets reminders) -> succeeded (paid by link) | cancelled (voided by the team). Refunds are in refunded_cents.
// dedupe_key is UNIQUE, so one logical charge (one balance per booking) can never make two rows even if a sweep overlaps itself, and the
// Stripe idempotency key derives from the row id for the same reason.
export type Charge = {
  id: number; booking_id: number; charge_type: string; dedupe_key: string; line_items: string | null; amount_cents: number; status: string; stripe_payment_intent_id: string | null;
  failure_code: string; failure_message: string; attempts: number; payment_link_id: string | null; payment_link_url: string | null; failed_at: number | null; reminders_sent: number;
  next_reminder_at: number | null; escalated_at: number | null; paid_at: number | null; paid_via: string; refunded_cents: number; created_by: string | null; created_at: number; updated_at: number;
};
type LineItem = { kind: string; name: string; qty: number; unit_cents: number; amount_cents: number };
type PI = { id?: string; status?: string; amount_received?: number; payment_method?: unknown; metadata?: Record<string, string>; last_payment_error?: { code?: string; message?: string } };

const MAX_SYSTEM_ATTEMPTS = 3;
// Stripe error codes that mean "the card didn't work" (follow up with the customer) rather than "our system broke".
const CARD_FAILURE = new Set(["card_declined", "authentication_required", "expired_card", "incorrect_cvc", "insufficient_funds", "processing_error", "incorrect_number", "no_saved_card", "payment_intent_authentication_failure", "card_decline_rate_limit_exceeded"]);
export const TYPE_LABEL: Record<string, string> = { deposit: "Deposit", full: "Session (paid in full)", balance: "Remaining balance", overage: "Overtime & extras", addon: "Add-ons", custom: "Additional charge" };

export const getCharge = (id: number) => db.prepare("SELECT * FROM studio_charges WHERE id = ?").get(id) as Charge | undefined;
export const chargesFor = (bookingId: number) => db.prepare("SELECT * FROM studio_charges WHERE booking_id = ? ORDER BY id").all(bookingId) as Charge[];
const byDedupe = (k: string) => db.prepare("SELECT * FROM studio_charges WHERE dedupe_key = ?").get(k) as Charge | undefined;
const byIntent = (pi: string) => db.prepare("SELECT * FROM studio_charges WHERE stripe_payment_intent_id = ?").get(pi) as Charge | undefined;
function update(id: number, data: Record<string, string | number | null>) {
  const cols = Object.keys(data);
  db.prepare(`UPDATE studio_charges SET ${cols.map((c) => `${c} = ?`).join(", ")}, updated_at = ? WHERE id = ?`).run(...cols.map((c) => data[c]), Date.now(), id);
}
export const describe = (c: Charge): string => {
  let items: LineItem[] = [];
  try { items = JSON.parse(c.line_items ?? "[]"); } catch {}
  return items.length ? items.map((i) => `${i.qty > 1 ? `${i.qty}x ` : ""}${i.name} ${dollars(i.amount_cents)}`).join("; ") : TYPE_LABEL[c.charge_type] ?? c.charge_type;
};
const meta = (b: BookingFull, c: Charge, description = ""): Record<string, string> =>
  stripe.metadata({ bookingId: b.id, chargeId: c.id, chargeType: c.charge_type, bookingType: b.booking_type, startAt: b.start_at, clientName: b.client_name, description: description || describe(c) });

// Inserts a charge row, or returns the existing one if this dedupe key was already used.
export function createCharge(bookingId: number, type: string, dedupeKey: string, amountCents: number, items: LineItem[] = [], createdBy: string | null = null): number {
  const existing = byDedupe(dedupeKey);
  if (existing) return existing.id;
  try {
    const now = Date.now();
    const r = db.prepare("INSERT INTO studio_charges (booking_id, charge_type, dedupe_key, line_items, amount_cents, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?)")
      .run(bookingId, type, dedupeKey, JSON.stringify(items), amountCents, createdBy, now, now);
    writeEvent("charge_created", bookingId, { chargeId: Number(r.lastInsertRowid), type, amountCents }, createdBy);
    return Number(r.lastInsertRowid);
  } catch {
    return byDedupe(dedupeKey)?.id ?? 0; // lost a race on the unique key: the other request's row wins
  }
}

// Charge the saved card for a pending off-session charge. Returns 'processing' (sent; the webhook finishes it), 'failed' (a card
// problem: payment link sent), 'retry' (a system problem: left pending, the team alerted) or the charge's current status.
export async function runOffSession(chargeId: number): Promise<string> {
  const c = getCharge(chargeId);
  if (!c) return "missing";
  if (c.status !== "pending") return c.status;
  const b = loadBooking(c.booking_id);
  if (!b) return "missing";
  if (!b.stripe_customer_id) { await handleFailure(c.id, "no_saved_card", "There is no card on file for this booking."); return "failed"; }

  const attempts = c.attempts + 1;
  update(c.id, { attempts });
  const room = getRoom(b.room_id);
  const r = await stripe.chargeOffSession({ mode: stripe.pinnedMode(b.id), customerId: b.stripe_customer_id, paymentMethodId: b.stripe_payment_method_id, amountCents: c.amount_cents, meta: meta(b, c), description: `${room?.name ?? "Studio"}, ${TYPE_LABEL[c.charge_type] ?? c.charge_type}, ${b.start_at.slice(0, 10)}`, idempotencyKey: `studio-charge-${c.id}` });

  if (r.ok && r.data.id) {
    if (r.data.status === "requires_action" || r.data.status === "requires_payment_method") {
      update(c.id, { stripe_payment_intent_id: String(r.data.id) });
      await handleFailure(c.id, "authentication_required", "The bank asked the customer to authenticate this payment.", String(r.data.id));
      return "failed";
    }
    update(c.id, { status: "processing", stripe_payment_intent_id: String(r.data.id) });
    writeEvent("charge_sent", b.id, { chargeId: c.id, paymentIntent: r.data.id, stripeStatus: r.data.status }, null);
    return "processing";
  }

  const e = r.ok ? null : r.error;
  if (e && (e.type === "card_error" || CARD_FAILURE.has(e.code))) {
    if (e.paymentIntentId) update(c.id, { stripe_payment_intent_id: e.paymentIntentId });
    await handleFailure(c.id, e.code || e.declineCode, e.message, e.paymentIntentId);
    return "failed";
  }
  // network, a Stripe outage, bad configuration: our problem, not a decline
  mail.alert(`charge_error_${c.id}`, `Payment job error for booking #${b.id}`, `Charge #${c.id} (${c.charge_type}, ${dollars(c.amount_cents)}) for ${b.client_name} could not be sent to Stripe.\nAttempt ${attempts} of ${MAX_SYSTEM_ATTEMPTS}.\nStripe/HTTP said: ${e?.message ?? "no PaymentIntent id returned"}`);
  writeEvent("charge_system_error", b.id, { chargeId: c.id, message: e?.message ?? "no id" }, null);
  if (attempts >= MAX_SYSTEM_ATTEMPTS) { await handleFailure(c.id, "system_error", "We could not reach our payment processor."); return "failed"; }
  return "retry";
}

// A charge couldn't be collected from the saved card: the customer is emailed a payment link, the team is alerted, the booking is flagged.
// Idempotent: the synchronous API error and the later payment_failed webhook both land here, and only the first does anything.
export async function handleFailure(chargeId: number, code: string, message: string, piId = ""): Promise<boolean> {
  const c = getCharge(chargeId);
  if (!c || ["failed", "succeeded", "cancelled"].includes(c.status)) return false;
  const b = loadBooking(c.booking_id);
  if (!b) return false;
  // claim the failure before the slow part so a concurrent webhook can't send a second link
  update(c.id, { status: "failed", failed_at: Date.now(), failure_code: code.slice(0, 64), failure_message: message.slice(0, 255) });
  const room = getRoom(b.room_id);
  const link = await stripe.createPaymentLink({ mode: stripe.pinnedMode(b.id), chargeId: c.id, amountCents: c.amount_cents, productName: `Lasting Media Studio, ${TYPE_LABEL[c.charge_type] ?? c.charge_type} (${b.start_at.slice(5, 10)})`, meta: meta(b, c), description: describe(c) });
  const url = link.ok ? String(link.data.url ?? "") : "";
  if (!url) mail.alert(`payment_link_${c.id}`, `Could not create a payment link for charge #${c.id}`, `Booking #${b.id} (${b.client_name}). The customer has NOT been sent a way to pay ${dollars(c.amount_cents)}. Error: ${link.ok ? "no url" : link.error.message}`);
  const interval = Math.max(1, getStudioSettings().reminderIntervalHours);
  update(c.id, { payment_link_id: link.ok ? String(link.data.id ?? "") || null : null, payment_link_url: url || null, next_reminder_at: Date.now() + interval * 3600_000, ...(piId ? { stripe_payment_intent_id: piId } : {}) });
  if (c.charge_type === "balance") db.prepare("UPDATE studio_bookings SET balance_charge_status = 'failed', updated_at = ? WHERE id = ?").run(Date.now(), b.id);
  refreshPaymentFlag(b.id);
  writeEvent("charge_failed", b.id, { chargeId: c.id, code, message, room: room?.name }, null);
  mail.chargeFailed(c.id);
  return true;
}

// payment_intent.succeeded is the ONLY place a charge becomes paid.
export async function handlePaymentIntentSucceeded(pi: PI): Promise<boolean> {
  if (!pi.id) return false;
  const m = pi.metadata ?? {};
  const c = (m.charge_id ? getCharge(Number(m.charge_id)) : undefined) ?? byIntent(pi.id);
  if (!c) return false; // not one of ours
  // amount guard: a metadata match on a different amount is not this charge
  if (typeof pi.amount_received === "number" && pi.amount_received > 0 && pi.amount_received !== c.amount_cents) {
    mail.alert(`pi_amount_mismatch_${pi.id}`, "Payment amount did not match the charge", `PaymentIntent ${pi.id} received ${pi.amount_received} cents but charge #${c.id} is for ${c.amount_cents} cents. Not marked paid, check Stripe.`);
    return false;
  }
  return markSucceeded(c, pi);
}

async function markSucceeded(c: Charge, pi: PI): Promise<boolean> {
  if (c.status === "succeeded") return false;
  const via = pi.metadata?.studio_source === "payment_link" ? "payment_link" : c.charge_type === "deposit" || c.charge_type === "full" ? "checkout" : "card_on_file";
  update(c.id, { status: "succeeded", paid_at: Date.now(), paid_via: via, stripe_payment_intent_id: String(pi.id), next_reminder_at: null });
  if (c.payment_link_id) { const off = await stripe.deactivatePaymentLink(c.payment_link_id, stripe.pinnedMode(c.booking_id)); if (!off.ok) writeEvent("payment_link_deactivate_failed", c.booking_id, { chargeId: c.id, message: off.error.message }, null); }
  writeEvent("charge_succeeded", c.booking_id, { chargeId: c.id, paymentIntent: pi.id, via }, null);
  const b = loadBooking(c.booking_id);
  if (!b) return true;

  if (c.charge_type === "deposit" || c.charge_type === "full") {
    db.prepare("UPDATE studio_bookings SET stripe_payment_intent_id = ?" + (typeof pi.payment_method === "string" ? ", stripe_payment_method_id = ?" : "") + ", updated_at = ? WHERE id = ?")
      .run(...[String(pi.id), ...(typeof pi.payment_method === "string" ? [pi.payment_method] : []), Date.now(), b.id]);
    await afterCheckoutPaid(b.id);
  } else if (c.charge_type === "balance") {
    db.prepare("UPDATE studio_bookings SET balance_charge_status = 'charged', updated_at = ? WHERE id = ?").run(Date.now(), b.id);
  }
  refreshPaymentFlag(b.id);
  mail.chargeReceipt(c.id);
  return true;
}

// The checkout payment landed: confirm the booking, give the customer their account, send the emails. If the hold ran out and the time
// was taken meanwhile, refund the payment instead of double-booking the studio.
async function afterCheckoutPaid(bookingId: number) {
  await refreshBusy(); // if the hold ran out, confirming re-checks the slot against the calendars
  const outcome = confirmPaidBooking(bookingId);
  if (outcome === "confirmed") {
    const b = loadBooking(bookingId)!;
    let invite: string | null = null;
    try {
      const cust = await ensureCustomer(b.client_email, b.client_name);
      if (cust.clientId) db.prepare("UPDATE studio_bookings SET client_id = ?, updated_at = ? WHERE id = ?").run(cust.clientId, Date.now(), bookingId);
      invite = cust.inviteLink;
    } catch (e) { log.error("could not set up the customer's account", e); }
    mail.bookingConfirmed(bookingId, invite);
  } else if (outcome === "conflict") {
    let refunded = 0;
    for (const c of chargesFor(bookingId)) if (c.status === "succeeded") { const r = await refund(c.id); if (r.ok) refunded += r.amount; }
    db.prepare("UPDATE studio_bookings SET status = 'cancelled', hold_expires_at = NULL, google_dirty = 1, updated_at = ? WHERE id = ?").run(Date.now(), bookingId);
    writeEvent("paid_after_hold_conflict", bookingId, { refundedCents: refunded }, null);
    mail.alert(`late_payment_conflict_${bookingId}`, "Payment arrived after the slot was taken", `Booking #${bookingId}: the checkout hold expired before payment completed and the slot was taken meanwhile. Refunded ${dollars(refunded)} automatically; the customer was emailed.`);
    mail.conflictRefunded(bookingId, refunded);
  }
}

// payment_intent.payment_failed. Checkout and payment-link payments are on-session (the customer sees the error and retries),
// so only off-session charges start the failure path here.
export async function handlePaymentIntentFailed(pi: PI): Promise<boolean> {
  if (!pi.id) return false;
  const m = pi.metadata ?? {};
  if (m.studio_source === "payment_link") return false;
  const c = (m.charge_id ? getCharge(Number(m.charge_id)) : undefined) ?? byIntent(pi.id);
  if (!c || c.charge_type === "deposit" || c.charge_type === "full") return false;
  return handleFailure(c.id, pi.last_payment_error?.code || "card_declined", pi.last_payment_error?.message ?? "", pi.id);
}

// charge.refunded: keeps refunds made in the Stripe dashboard in the ledger too.
export function handleChargeRefunded(sc: { payment_intent?: string; amount_refunded?: number }): boolean {
  if (!sc.payment_intent) return false;
  const c = byIntent(sc.payment_intent);
  if (!c) return false;
  const refunded = sc.amount_refunded ?? 0;
  if (refunded !== c.refunded_cents) { update(c.id, { refunded_cents: refunded }); writeEvent("charge_refund_synced", c.booking_id, { chargeId: c.id, refundedCents: refunded }, null); }
  return true;
}

// The remaining amount unless `amountCents` is given. Admin only (the route enforces who).
export async function refund(chargeId: number, amountCents = 0, by: string | null = null): Promise<{ ok: true; amount: number } | { ok: false; error: string }> {
  const c = getCharge(chargeId);
  if (!c || c.status !== "succeeded" || !c.stripe_payment_intent_id) return { ok: false, error: "Only a paid charge can be refunded." };
  const remaining = c.amount_cents - c.refunded_cents;
  if (amountCents > remaining && remaining > 0) return { ok: false, error: `Only ${dollars(remaining)} is left to refund on this charge.` };
  const amount = amountCents > 0 ? amountCents : remaining;
  if (amount <= 0) return { ok: false, error: "This charge has already been fully refunded." };
  const r = await stripe.refundPayment(c.stripe_payment_intent_id, amount, `studio-refund-${c.id}-${c.refunded_cents}-${amount}`, stripe.pinnedMode(c.booking_id));
  if (!r.ok) return { ok: false, error: r.error.message };
  update(c.id, { refunded_cents: c.refunded_cents + amount });
  writeEvent("charge_refunded", c.booking_id, { chargeId: c.id, amountCents: amount, refundId: r.data.id }, by);
  return { ok: true, amount };
}

// "Stop chasing this": settled another way, or written off. Deactivates the payment link and stops reminders.
export async function voidCharge(chargeId: number, reason = ""): Promise<boolean> {
  const c = getCharge(chargeId);
  if (!c || !["pending", "failed"].includes(c.status)) return false;
  if (c.payment_link_id) await stripe.deactivatePaymentLink(c.payment_link_id, stripe.pinnedMode(c.booking_id));
  update(c.id, { status: "cancelled", next_reminder_at: null });
  if (c.charge_type === "balance") db.prepare("UPDATE studio_bookings SET balance_charge_status = 'cancelled', updated_at = ? WHERE id = ?").run(Date.now(), c.booking_id);
  refreshPaymentFlag(c.booking_id);
  writeEvent("charge_voided", c.booking_id, { chargeId: c.id, reason }, null);
  return true;
}

// The booking-level flag the calendar shows ("balance unpaid").
export function refreshPaymentFlag(bookingId: number): string {
  let flag = "";
  for (const c of chargesFor(bookingId)) { if (c.status !== "failed") continue; if (c.charge_type === "balance") { flag = "balance_unpaid"; break; } flag = "charge_unpaid"; }
  db.prepare("UPDATE studio_bookings SET payment_flag = ?, updated_at = ? WHERE id = ?").run(flag, Date.now(), bookingId);
  return flag;
}

// ---- scheduled work (run by the worker and the cron endpoint) -----------------------------------------------------------------
let sweeping = false;
// Charges every confirmed booking whose balance is due (the session's end). Reschedules move balance_due_at and cancellations take the
// booking out of 'confirmed', so cancelling or moving the balance job needs no separate job queue.
export async function runBalanceSweep(): Promise<Record<string, number>> {
  const summary: Record<string, number> = { processing: 0, failed: 0, retry: 0, skipped: 0 };
  if (sweeping) return summary;
  sweeping = true;
  try {
    const due = db.prepare("SELECT * FROM studio_bookings WHERE status = 'confirmed' AND balance_charge_status IN ('pending', 'processing') AND balance_due_at IS NOT NULL AND balance_due_at <= ? AND amount_due_cents > deposit_cents").all(nowLocal()) as BookingFull[];
    for (const b of due) {
      const amount = b.amount_due_cents - b.deposit_cents;
      const id = createCharge(b.id, "balance", `balance:${b.id}`, amount, [{ kind: "balance", name: "Remaining session balance", qty: 1, unit_cents: amount, amount_cents: amount }]);
      const c = id ? getCharge(id) : undefined;
      if (!c || c.status !== "pending") { summary.skipped++; continue; } // already sent (waiting for the webhook) or finished
      db.prepare("UPDATE studio_bookings SET balance_charge_status = 'processing', updated_at = ? WHERE id = ?").run(Date.now(), b.id);
      const result = await runOffSession(c.id);
      if (result === "retry") db.prepare("UPDATE studio_bookings SET balance_charge_status = 'pending', updated_at = ? WHERE id = ?").run(Date.now(), b.id); // the next sweep tries again
      summary[result in summary ? result : "skipped"]++;
    }
  } finally { sweeping = false; }
  return summary;
}

// Off-session charges left 'pending' by a system error (Stripe unreachable) are retried on the next ticks with the same idempotency key.
export async function runPendingRetries(): Promise<number> {
  const rows = db.prepare("SELECT id FROM studio_charges WHERE status = 'pending' AND charge_type IN ('overage', 'addon', 'custom') AND updated_at <= ?").all(Date.now() - 4 * 60_000) as { id: number }[];
  for (const r of rows) await runOffSession(r.id);
  return rows.length;
}

// Reminders for unpaid charges, then one escalation to the team after the configured number. Count and interval are settings.
export function runReminders(): number {
  const { reminderCount: count, reminderIntervalHours } = getStudioSettings();
  const interval = Math.max(1, reminderIntervalHours) * 3600_000;
  const due = db.prepare("SELECT * FROM studio_charges WHERE status = 'failed' AND next_reminder_at IS NOT NULL AND next_reminder_at <= ?").all(Date.now()) as Charge[];
  let sent = 0;
  for (const c of due) {
    let reminders = c.reminders_sent;
    if (reminders < count) {
      reminders++;
      update(c.id, { reminders_sent: reminders, next_reminder_at: reminders < count ? Date.now() + interval : null });
      writeEvent("charge_reminder_sent", c.booking_id, { chargeId: c.id, number: reminders, of: count }, null);
      mail.chargeReminder(c.id, reminders, count);
      sent++;
    } else update(c.id, { next_reminder_at: null });
    if (reminders >= count && !c.escalated_at) {
      update(c.id, { escalated_at: Date.now(), next_reminder_at: null });
      writeEvent("charge_escalated", c.booking_id, { chargeId: c.id }, null);
      mail.chargeEscalated(c.id);
    }
  }
  return sent;
}

// What a booking has paid so far, for the team's calendar.
export function paymentSummary(bookingId: number): { paidCents: number; refundedCents: number } {
  const r = db.prepare("SELECT COALESCE(SUM(CASE WHEN status = 'succeeded' THEN amount_cents ELSE 0 END), 0) AS paid, COALESCE(SUM(refunded_cents), 0) AS refunded FROM studio_charges WHERE booking_id = ?").get(bookingId) as { paid: number; refunded: number };
  return { paidCents: r.paid, refundedCents: r.refunded };
}

// ---- support actions for the team ---------------------------------------------------------------------------------------

// Send the customer the link to pay an unpaid charge again, making the link first if it never got one (Stripe was unreachable then).
export async function resendPaymentLink(chargeId: number, by: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const c = getCharge(chargeId);
  if (!c || (c.status !== "failed" && c.status !== "pending")) return { ok: false, error: "Only an unpaid charge has a payment link to send." };
  const b = loadBooking(c.booking_id);
  if (!b || b.status === "cancelled" || b.status === "abandoned") return { ok: false, error: "This booking is closed, so there is nothing to collect." };
  let url = c.payment_link_url ?? "";
  if (!url) {
    const link = await stripe.createPaymentLink({ mode: stripe.pinnedMode(b.id), chargeId: c.id, amountCents: c.amount_cents, productName: `Lasting Media Studio, ${TYPE_LABEL[c.charge_type] ?? c.charge_type} (${b.start_at.slice(5, 10)})`, meta: meta(b, c), description: describe(c) });
    if (!link.ok) return { ok: false, error: `Stripe could not make a payment link: ${link.error.message}` };
    url = String(link.data.url ?? "");
    if (!url) return { ok: false, error: "Stripe did not return a payment link." };
    update(c.id, { payment_link_id: String(link.data.id ?? "") || null, payment_link_url: url });
  }
  if (!mail.resendPaymentLink(c.id)) return { ok: false, error: "The link could not be emailed." };
  writeEvent("payment_link_resent", b.id, { chargeId: c.id }, by);
  return { ok: true };
}

// A payment that went through in Stripe but never confirmed here (a missed webhook): ask Stripe, and confirm what it says is paid.
export async function verifyBookingPayment(bookingId: number, by: string): Promise<{ ok: true; changed: boolean; notes: string[] } | { ok: false; error: string }> {
  const todo = chargesFor(bookingId).filter((c) => c.status !== "succeeded" && c.status !== "cancelled" && c.stripe_payment_intent_id);
  if (!todo.length) return { ok: false, error: "There is no unconfirmed payment to check for this booking." };
  let changed = false;
  const notes: string[] = [];
  for (const c of todo) {
    const r = await stripe.retrievePaymentIntent(c.stripe_payment_intent_id!, stripe.pinnedMode(c.booking_id));
    if (!r.ok) return { ok: false, error: `Stripe could not be reached: ${r.error.message}` };
    const pi = r.data as PI;
    if (pi.status === "succeeded") { changed = (await handlePaymentIntentSucceeded({ ...pi, metadata: { ...(pi.metadata ?? {}), charge_id: String(c.id) } })) || changed; notes.push(`${describe(c)}: paid in Stripe, now confirmed.`); }
    else notes.push(`${describe(c)}: Stripe says "${pi.status ?? "unknown"}", so it has not been paid.`);
  }
  writeEvent("payment_verified", bookingId, { notes }, by);
  return { ok: true, changed, notes };
}
