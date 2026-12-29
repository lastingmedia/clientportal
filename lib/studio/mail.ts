import { db } from "../db";
import { adminEmails } from "../auth";
import { log } from "../log";
import { sendMail } from "../mail";
import { baseUrl } from "../notify";
import { dollars } from "./pricing";
import { getRoom } from "./availability";
import { getSetting, setSetting } from "../settings";
import { overtimeSentence } from "./policy";
import { minutesBetween } from "./time";
import { emailsSetting } from "./setup";
import { icsFor } from "./manage";

// Emails for bookings and payments. Plain text (the mailer wraps them in the branded layout), sent after the fact and never
// allowed to fail the action that caused them: a mail problem is logged, not thrown.
type B = { id: number; room_id: number; start_at: string; end_at: string; client_name: string; client_email: string; amount_due_cents: number; deposit_cents: number; manage_token: string; booking_type: string };
const booking = (id: number) => db.prepare("SELECT id, room_id, start_at, end_at, client_name, client_email, amount_due_cents, deposit_cents, manage_token, booking_type FROM studio_bookings WHERE id = ?").get(id) as B | undefined;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const clock = (s: string) => { const h = Number(s.slice(11, 13)); return `${h % 12 || 12}:${s.slice(14, 16)} ${h < 12 ? "AM" : "PM"}`; };
export const when = (start: string, end: string) => {
  const d = new Date(Date.UTC(+start.slice(0, 4), +start.slice(5, 7) - 1, +start.slice(8, 10)));
  return `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}, ${clock(start)} to ${clock(end)}`;
};
const cutoffHours = () => Number(getSetting("studio_cancel_cutoff_hours") ?? 24) || 24;
const roomName = (b: B) => getRoom(b.room_id)?.name ?? "the studio";
const safe = (what: string, p: Promise<unknown>) => p.catch((e) => log.error(`studio mail failed: ${what}`, e));
// Studio admins (the people who manage bookings and money), not every team member. An admin can be listed twice (in OWNER_EMAILS and as an
// account), so each address is mailed once.
const admins = () => [...new Set([...adminEmails(), ...(db.prepare("SELECT email FROM users WHERE role = 'admin' AND active = 1").all() as { email: string }[]).map((r) => r.email)].map((e) => e.toLowerCase()))];
// The studio inbox from Setup when one is set, otherwise every admin.
const teamRecipients = () => { const set = emailsSetting("studio_notify_emails"); return set.length ? set : admins(); };
const team = (subject: string, text: string) => Promise.all(teamRecipients().map((to) => sendMail(to, subject, text)));
// Charges still unpaid after every reminder: the escalation address when one is set, otherwise the same people as the rest of the team mail.
const escalation = (subject: string, text: string) => { const set = emailsSetting("studio_escalation_emails"); return Promise.all((set.length ? set : teamRecipients()).map((to) => sendMail(to, subject, text))); };
// Mail to a customer: replies go to the studio, and the sender's display name can be the studio's.
const toCustomer = (to: string, subject: string, text: string, opts: Parameters<typeof sendMail>[3] = {}) =>
  sendMail(to, subject, text, { ...opts, replyTo: (getSetting("studio_reply_to") ?? "") || emailsSetting("studio_notify_emails")[0] || undefined, fromName: (getSetting("studio_from_name") ?? "") || undefined });

// A problem the team should know about (a failed payment job, a bad webhook). Throttled to one email per kind every 6 hours.
export function alert(key: string, subject: string, body: string) {
  try {
    const k = `studio_alert_${key}`.slice(0, 80), last = Number(getSetting(k) ?? 0);
    if (Date.now() - last < 6 * 3600_000) return;
    setSetting(k, String(Date.now()));
    void safe("alert", team(`Studio alert: ${subject}`, `${body}\n\n${baseUrl() ?? ""}/studio`));
  } catch (e) { log.error("studio alert failed", e); }
}

const lookLine = (id: number) => { const l = (db.prepare("SELECT studio_look FROM studio_bookings WHERE id = ?").get(id) as { studio_look: string } | undefined)?.studio_look; return l ? `\nStudio look: ${l}` : ""; };
// `resend`: the team asked for the customer's confirmation again, so only the customer is emailed.
// Shared pieces of the customer emails: the studio's name for the sign-off, the address with a map link, and how long a session is.
const studioName = () => (getSetting("studio_from_name") ?? "").trim() || "Lasting Media Studio";
const signoff = () => ["", "Thanks,", studioName(), "Questions? Just reply to this email."];
const hoursText = (start: string, end: string) => { const h = minutesBetween(start, end) / 60; return `${h} ${h === 1 ? "hour" : "hours"}`; };
const mapUrl = (a: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(a)}`;
const whereLines = (): string[] => { const a = (getSetting("studio_address") ?? "").trim(); return a ? [`Where: [${a}](${mapUrl(a)})`] : []; };
const shortWhen = (start: string) => { const d = new Date(Date.UTC(+start.slice(0, 4), +start.slice(5, 7) - 1, +start.slice(8, 10))); return `${DAYS[d.getUTCDay()]} ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${clock(start).replace(":00", "")}`; };

// `resend`: the team asked for the customer's confirmation again, so only the customer is emailed.
export function bookingConfirmed(id: number, newAccountLink?: string | null, resend = false) {
  const b = booking(id); if (!b) return;
  const base = baseUrl() ?? "";
  const x = db.prepare("SELECT studio_look, show_title FROM studio_bookings WHERE id = ?").get(id) as { studio_look: string; show_title: string } | undefined;
  const money = b.amount_due_cents === 0 ? "Included in your retainer, no charge" : b.deposit_cents >= b.amount_due_cents ? `${dollars(b.amount_due_cents)}, paid in full` : `${dollars(b.amount_due_cents)}. ${dollars(b.deposit_cents)} deposit paid now; the remaining ${dollars(b.amount_due_cents - b.deposit_cents)} is charged to your card when your session ends`;
  const lines = [`Hi ${b.client_name.split(" ")[0]},`, "", "You're booked! Here are your details:", "",
    `Studio: ${roomName(b)}${x?.studio_look ? ` (${x.studio_look})` : ""}`,
    `When: ${when(b.start_at, b.end_at)} (${hoursText(b.start_at, b.end_at)})`,
    ...whereLines(),
    ...(x?.show_title ? [`Project: ${x.show_title}`] : []),
    `Total: ${money}`, "",
    `[Add to your calendar](${base}/api/booking/${b.manage_token}/ics)`,
    `Free changes until ${cutoffHours()} hours before your session: [change or cancel this booking](${base}/booking/${b.manage_token})`, ""];
  // online bookings invite the guest to their own account in the portal (to manage bookings and more); the team's bookings just link to the bookings page
  if (b.booking_type === "public" && newAccountLink) lines.push(`Want to manage your bookings and more? Set up your own account in our portal: [Set your password](${newAccountLink}) (the link works once and expires in 7 days).`);
  else if (b.booking_type === "public") lines.push(`Want to manage your bookings and more? Set up your own account in our portal: [Sign in](${base}/login) with this email address.`);
  else lines.push(`[See all your bookings](${base}/bookings)`);
  lines.push(...signoff());
  void safe("confirmation", toCustomer(b.client_email, `Your session is booked: ${roomName(b)}, ${shortWhen(b.start_at)}`, lines.join("\n"), { attachments: calendarFile(b.manage_token) }));
  if (!resend) void safe("confirmation (team)", team(`New booking: ${b.client_name}, ${roomName(b)}, ${when(b.start_at, b.end_at)}`, `${b.client_name} (${b.client_email}) booked ${roomName(b)}, ${when(b.start_at, b.end_at)}.\nTotal ${dollars(b.amount_due_cents)}, paid now ${dollars(b.deposit_cents)}.${lookLine(id)}\n\n${base}/studio`));
}

// The booking as a calendar-file attachment, so it lands in the customer's calendar with one tap.
const calendarFile = (token: string) => { const f = icsFor(token); return f ? [{ filename: f.filename, content: f.body, contentType: "text/calendar; charset=utf-8; method=PUBLISH" }] : []; };

export function cancelled(id: number, refundedCents: number, refundEligible: boolean) {
  const b = booking(id); if (!b) return;
  const base = baseUrl() ?? "";
  const t = [`Hi ${b.client_name.split(" ")[0]},`, "", `Your booking for ${roomName(b)}, ${when(b.start_at, b.end_at)} has been cancelled.`, "",
    refundedCents > 0 ? `We've refunded ${dollars(refundedCents)} to your card. It can take 5 to 10 business days to appear.` : refundEligible ? "" : `Under our cancellation policy this booking isn't eligible for a refund (cancel at least ${cutoffHours()} hours ahead for one).`,
    "", `Want another time? [Book another time](${base}/book)`, ...signoff()].filter((l, i, a) => l !== "" || a[i - 1] !== "");
  void safe("cancellation", toCustomer(b.client_email, `Booking cancelled: ${roomName(b)}, ${shortWhen(b.start_at)}`, t.join("\n")));
}

export function conflictRefunded(id: number, refundedCents: number) {
  const b = booking(id); if (!b) return;
  void safe("conflict", toCustomer(b.client_email, "Your payment was refunded", `Hi ${b.client_name.split(" ")[0]},\n\nYour payment arrived after the time you chose had been taken by someone else, so we couldn't confirm ${roomName(b)}, ${when(b.start_at, b.end_at)}. We've refunded ${dollars(refundedCents)} to your card in full. We're sorry, please book another time at ${baseUrl() ?? ""}/book.`));
}

type C = { id: number; booking_id: number; charge_type: string; amount_cents: number; payment_link_url: string | null; failure_message: string; reminders_sent: number };
const charge = (id: number) => db.prepare("SELECT id, booking_id, charge_type, amount_cents, payment_link_url, failure_message, reminders_sent FROM studio_charges WHERE id = ?").get(id) as C | undefined;
const label = (t: string) => ({ deposit: "deposit", full: "session payment", balance: "remaining balance", overage: "overtime and extras", addon: "add-ons", custom: "additional charge" } as Record<string, string>)[t] ?? t;

// The card on file didn't work: the customer gets a payment link, the team an alert.
export function chargeFailed(chargeId: number) {
  const c = charge(chargeId); const b = c && booking(c.booking_id); if (!c || !b) return;
  const link = c.payment_link_url ? `\nPay securely here: ${c.payment_link_url}\n` : "\nPlease contact us to arrange payment.\n";
  void safe("charge failed", toCustomer(b.client_email, `Payment needed: ${dollars(c.amount_cents)} for your ${roomName(b)} session`, `Hi ${b.client_name.split(" ")[0]},\n\nWe couldn't charge your card for the ${label(c.charge_type)} of ${dollars(c.amount_cents)} for ${roomName(b)}, ${when(b.start_at, b.end_at)}.${link}\nThank you.`, c.payment_link_url ? { cta: { label: "Pay now", url: c.payment_link_url } } : {}));
  void safe("charge failed (team)", team(`Payment failed: ${b.client_name}, ${dollars(c.amount_cents)}`, `The ${label(c.charge_type)} of ${dollars(c.amount_cents)} for ${b.client_name} (${b.client_email}), ${roomName(b)}, ${when(b.start_at, b.end_at)} could not be collected.\nReason: ${c.failure_message || "card declined"}.\nThe customer has been emailed a payment link and will get reminders.\n\n${baseUrl() ?? ""}/studio`));
}
export function chargeReminder(chargeId: number, n: number, of: number) {
  const c = charge(chargeId); const b = c && booking(c.booking_id); if (!c || !b) return;
  void safe("reminder", toCustomer(b.client_email, `Reminder: ${dollars(c.amount_cents)} is still unpaid for your ${roomName(b)} session`, `Hi ${b.client_name.split(" ")[0]},\n\nThis is reminder ${n} of ${of}. The ${label(c.charge_type)} of ${dollars(c.amount_cents)} for ${roomName(b)}, ${when(b.start_at, b.end_at)} hasn't been paid.\n${c.payment_link_url ? `\nPay securely here: ${c.payment_link_url}\n` : "\nPlease contact us to arrange payment.\n"}\nThank you.`, c.payment_link_url ? { cta: { label: "Pay now", url: c.payment_link_url } } : {}));
}
export function chargeEscalated(chargeId: number) {
  const c = charge(chargeId); const b = c && booking(c.booking_id); if (!c || !b) return;
  void safe("escalation", escalation(`Unpaid after ${c.reminders_sent} reminders: ${b.client_name}, ${dollars(c.amount_cents)}`, `${b.client_name} (${b.client_email}) still hasn't paid the ${label(c.charge_type)} of ${dollars(c.amount_cents)} for ${roomName(b)}, ${when(b.start_at, b.end_at)}, after ${c.reminders_sent} reminders. It needs a personal follow-up, or void the charge if it was settled another way.\n\n${baseUrl() ?? ""}/studio`));
}
// "2x Extra mic $50.00; Overtime (30 min past booked end) $150.00" from the ledger row's line items
const itemised = (id: number): string[] => {
  try {
    const raw = (db.prepare("SELECT line_items FROM studio_charges WHERE id = ?").get(id) as { line_items: string | null } | undefined)?.line_items;
    return (JSON.parse(raw ?? "[]") as { name: string; qty: number; amount_cents: number }[]).map((i) => `  ${i.qty > 1 ? `${i.qty} x ` : ""}${i.name}: ${dollars(i.amount_cents)}`);
  } catch { return []; }
};
export function chargeReceipt(chargeId: number) {
  const c = charge(chargeId); const b = c && booking(c.booking_id); if (!c || !b || c.charge_type === "deposit" || c.charge_type === "full") return; // checkout is covered by the confirmation
  const lines = itemised(c.id);
  void safe("receipt", toCustomer(b.client_email, `Receipt: ${dollars(c.amount_cents)} for your ${roomName(b)} session`, `Hi ${b.client_name.split(" ")[0]},\n\nWe received your payment of ${dollars(c.amount_cents)} (${label(c.charge_type)}) for ${roomName(b)}, ${when(b.start_at, b.end_at)}.${lines.length ? `\n\n${lines.join("\n")}` : ""}\n\nThank you.`));
}

// The once-a-day list for the team of everything charged at close-out.
export function dailySummary(date: string, chargeIds: number[]) {
  const rows = chargeIds.map((id) => { const c = charge(id); const b = c && booking(c.booking_id); return c && b ? { c, b } : null; }).filter((x): x is { c: C; b: B } => !!x);
  if (!rows.length) return;
  const total = rows.reduce((t, r) => t + r.c.amount_cents, 0);
  const out = rows.map(({ c, b }) => `${b.client_name}, ${roomName(b)}, ${when(b.start_at, b.end_at)}\n  ${dollars(c.amount_cents)} (${label(c.charge_type)}): ${(db.prepare("SELECT status FROM studio_charges WHERE id = ?").get(c.id) as { status: string }).status}${itemised(c.id).length ? `\n${itemised(c.id).join("\n")}` : ""}`);
  void safe("daily summary", team(`Close-out charges for ${date}: ${dollars(total)}`, `${rows.length} close-out ${rows.length === 1 ? "charge" : "charges"} today, ${dollars(total)} in all.\n\n${out.join("\n\n")}\n\n${baseUrl() ?? ""}/studio`));
}

// A customer moved their own booking.
export function rescheduled(id: number, oldStart: string, oldEnd: string) {
  const b = booking(id); if (!b) return;
  const base = baseUrl() ?? "";
  void safe("rescheduled", toCustomer(b.client_email, `Booking rescheduled: ${roomName(b)}, ${when(b.start_at, b.end_at)}`, `Hi ${b.client_name.split(" ")[0]},\n\nYour booking has been moved to ${roomName(b)}, ${when(b.start_at, b.end_at)} (it was ${when(oldStart, oldEnd)}).\n\nChange or cancel it, or add it to your calendar: ${base}/booking/${b.manage_token}`, { cta: { label: "View your booking", url: `${base}/booking/${b.manage_token}` } }));
  void safe("rescheduled (team)", team(`Customer rescheduled: ${b.client_name}, ${roomName(b)}, ${when(b.start_at, b.end_at)}`, `${b.client_name} (${b.client_email}) moved their booking to ${roomName(b)}, ${when(b.start_at, b.end_at)}. It was ${when(oldStart, oldEnd)}.\n\n${base}/studio`));
}
// A customer cancelled their own booking (they've already been emailed about the refund).
export function customerCancelled(id: number, refundedCents: number) {
  const b = booking(id); if (!b) return;
  void safe("customer cancelled (team)", team(`Customer cancelled: ${b.client_name}, ${roomName(b)}, ${when(b.start_at, b.end_at)}`, `${b.client_name} (${b.client_email}) cancelled ${roomName(b)}, ${when(b.start_at, b.end_at)}.\n${refundedCents > 0 ? `${dollars(refundedCents)} was refunded under the cancellation policy.` : "No refund was due under the cancellation policy."}\n\n${baseUrl() ?? ""}/studio`));
}

// Session reminders. The same facts in each (studio, date and time, address with a map link, the link to manage the booking), worded for how close the session is.
const LONG_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], LONG_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const longDate = (s: string) => { const d = new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10))); return `${LONG_DAYS[d.getUTCDay()]}, ${LONG_MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`; };
export function reminder(id: number, kind: "5day" | "day_before" | "morning") {
  const b = booking(id); if (!b || !b.client_email) return;
  const base = baseUrl() ?? "", room = roomName(b), time = clock(b.start_at), first = b.client_name.trim().split(/\s+/)[0];
  const address = (getSetting("studio_address") ?? "").trim();
  const text = {
    "5day": { heading: "Your studio session is coming up", intro: `Just a heads-up: your session is coming up on ${longDate(b.start_at)}. Here are the details:`, subject: `Coming up: ${room} on ${longDate(b.start_at)} at ${time}`, closing: "Plans changed? You can reschedule or cancel from your booking page." },
    morning: { heading: "See you today", intro: "Your studio session is today:", subject: `Today: ${room} at ${time}`, closing: "Running late or need to reach us? Just reply to this email." },
    day_before: { heading: "See you tomorrow", intro: "This is a reminder about your upcoming session:", subject: `Reminder: ${room} tomorrow at ${time}`, closing: "" },
  }[kind];
  const link = `${base}/booking/${b.manage_token}`;
  const lines = [text.heading, "", first ? `Hi ${first},` : "", text.intro, "", `${room}, ${when(b.start_at, b.end_at)}`];
  if (address) lines.push(`[${address}](${mapUrl(address)})`);
  if (b.booking_type === "public") lines.push("", `*NOTE: ${overtimeSentence()}*`);
  if (text.closing) lines.push("", text.closing);
  lines.push("", `View, reschedule or cancel this booking: ${link}`);
  void safe(`reminder (${kind})`, toCustomer(b.client_email, text.subject, lines.filter((l, i, a) => l !== "" || a[i - 1] !== "").join("\n"), { cta: { label: "View this booking", url: link } }));
}

// The team re-sends a customer the link to pay a charge that didn't go through.
export function resendPaymentLink(chargeId: number): boolean {
  const c = charge(chargeId); const b = c && booking(c.booking_id);
  if (!c || !b || !c.payment_link_url) return false;
  void safe("payment link resent", toCustomer(b.client_email, `Payment link: ${dollars(c.amount_cents)} for your ${roomName(b)} session`, [`Hi ${b.client_name.split(" ")[0]},`, "", `We weren't able to collect the ${label(c.charge_type)} of ${dollars(c.amount_cents)} for your ${roomName(b)} session on ${when(b.start_at, b.end_at)} from the card on file, so here is a secure link to pay it: [Pay now](${c.payment_link_url})`, "", "It only takes a minute, and you can pay with any card.", ...signoff()].join("\n")));
  return true
}
