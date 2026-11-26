import crypto from "node:crypto";
import { db } from "../db";
import { getSetting, setSetting } from "../settings";
import type { BookingFull } from "./bookings";
import { loadBooking, writeEvent } from "./bookings";
import { createCharge, chargesFor, getCharge, runOffSession, type Charge } from "./charges";
import * as mail from "./mail";
import { getStudioSettings } from "./setup";
import { addDays, addMinutes, localFromMs, minutesBetween, nowLocal } from "./time";

// Session close-out: overtime, add-ons and one-off lines charged to the card on file. This is the part that decides amounts, so it has
// no screens in it. Ported from the plugin's LMB_Closeout.
//
// Overtime is measured against the BOOKED end time, not when recording started: a late start comes out of the client's own booking. It is
// billed in whole hours; each extra hour is charged once the session runs the threshold (default 10) minutes into it:
//   extra_hours = floor((minutes_past_booked_end + (60 - threshold)) / 60)
// With a 10-minute threshold that is floor((m + 50) / 60): 0-9 -> 0, 10-69 -> 1, 70-129 -> 2, 130-189 -> 3.
type Fail = { error: string; status: number; code?: string };
const ok = { ok: true } as const;
const one = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const MAX_LINE_CENTS = 10_000_000; // no single line over $100,000
const MAX_OVERTIME_GAP_MINUTES = 12 * 60;

// ---- the add-on catalog -------------------------------------------------------------------------------------------------------
export type Addon = { id: number; name: string; description: string; priceCents: number; active: boolean; sortOrder: number };
type AddonRow = { id: number; name: string; description: string; price_cents: number; active: number; sort_order: number };
const addonOf = (r: AddonRow): Addon => ({ id: r.id, name: r.name, description: r.description, priceCents: r.price_cents, active: !!r.active, sortOrder: r.sort_order });
export const listAddons = (onlyActive = true): Addon[] =>
  (db.prepare(`SELECT * FROM studio_addons ${onlyActive ? "WHERE active = 1" : ""} ORDER BY sort_order, name COLLATE NOCASE`).all() as AddonRow[]).map(addonOf);

export function saveAddon(id: number, b: { name?: unknown; description?: unknown; priceCents?: unknown; active?: unknown; sortOrder?: unknown }): { id: number } | Fail {
  const existing = id ? (db.prepare("SELECT * FROM studio_addons WHERE id = ?").get(id) as AddonRow | undefined) : undefined;
  if (id && !existing) return { error: "not found", status: 404 };
  const name = b.name === undefined && existing ? existing.name : one(b.name, 120);
  if (!name) return { error: "Give the add-on a name", status: 400 };
  const price = b.priceCents === undefined && existing ? existing.price_cents : b.priceCents;
  if (typeof price !== "number" || !Number.isInteger(price) || price < 0 || price > MAX_LINE_CENTS) return { error: "The price is a whole number of cents", status: 400 };
  const sort = b.sortOrder === undefined ? existing?.sort_order ?? 0 : b.sortOrder;
  if (typeof sort !== "number" || !Number.isInteger(sort) || Math.abs(sort) > 1000) return { error: "Sort order is a small whole number", status: 400 };
  if (b.active !== undefined && typeof b.active !== "boolean") return { error: "active must be true or false", status: 400 };
  const active = b.active === undefined ? (existing ? existing.active : 1) : b.active ? 1 : 0;
  const desc = b.description === undefined && existing ? existing.description : one(b.description, 255);
  if (existing) { db.prepare("UPDATE studio_addons SET name = ?, description = ?, price_cents = ?, active = ?, sort_order = ? WHERE id = ?").run(name, desc, price, active, sort, id); return { id }; }
  return { id: Number(db.prepare("INSERT INTO studio_addons (name, description, price_cents, active, sort_order) VALUES (?, ?, ?, ?, ?)").run(name, desc, price, active, sort).lastInsertRowid) };
}

// ---- overtime -----------------------------------------------------------------------------------------------------------------
export function overtimeHoursForMinutes(minutesPastEnd: number): number {
  const minutes = Math.max(0, Math.trunc(minutesPastEnd));
  const threshold = Math.min(59, Math.max(0, getStudioSettings().overtimeThresholdMinutes));
  return Math.floor((minutes + (60 - threshold)) / 60);
}

export type Item = { kind: "overtime" | "addon" | "custom" | "balance"; name: string; qty: number; unit_cents: number; amount_cents: number; addon_id?: number };
// Overtime hours already charged on this booking (any charge that isn't voided), so a second close-out only bills the difference.
export function overtimeHoursAlreadyCharged(bookingId: number): number {
  let hours = 0;
  for (const c of chargesFor(bookingId)) {
    if (c.status === "cancelled") continue;
    let items: Item[] = [];
    try { items = JSON.parse(c.line_items ?? "[]"); } catch {}
    for (const i of items) if (i.kind === "overtime") hours += Number(i.qty) || 0;
  }
  return hours;
}

// "HH:MM" on the session's date as a wall-clock time. A time earlier than the session start is read as after midnight.
export function actualEnd(booking: { start_at: string }, hhmm: unknown): string | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(typeof hhmm === "string" ? hhmm.trim() : "");
  if (!m) return null;
  const end = `${booking.start_at.slice(0, 10)} ${m[1].padStart(2, "0")}:${m[2]}:00`;
  return end < booking.start_at ? addMinutes(end, 24 * 60) : end;
}

// ---- building a charge from the form ------------------------------------------------------------------------------------------
export type Built = { items: Item[]; totalCents: number; overtime: { minutesPast: number; hoursTotal: number; hoursAlready: number; hoursNew: number; actualEnd?: string } };
export type BuildInput = { actualEnd?: unknown; addons?: unknown; customDescription?: unknown; customAmount?: unknown };

export function build(booking: BookingFull, input: BuildInput): Built | Fail {
  const items: Item[] = [];
  const overtime: Built["overtime"] = { minutesPast: 0, hoursTotal: 0, hoursAlready: 0, hoursNew: 0 };

  const typed = typeof input.actualEnd === "string" ? input.actualEnd.trim() : "";
  if (typed) {
    const end = actualEnd(booking, typed);
    if (!end) return { error: "Enter the actual end time like 15:40.", status: 400 };
    const minutes = minutesBetween(booking.end_at, end);
    if (minutes > MAX_OVERTIME_GAP_MINUTES) return { error: "That end time is more than 12 hours after the booked end. Check it (use 24-hour time, like 15:40).", status: 400 };
    overtime.minutesPast = Math.max(0, minutes);
    overtime.hoursTotal = overtimeHoursForMinutes(minutes);
    overtime.hoursAlready = overtimeHoursAlreadyCharged(booking.id);
    overtime.hoursNew = Math.max(0, overtime.hoursTotal - overtime.hoursAlready);
    overtime.actualEnd = end;
    if (overtime.hoursNew > 0) {
      const rate = getStudioSettings().overtimeRateCents;
      items.push({ kind: "overtime", name: `Overtime (${overtime.minutesPast} min past booked end)`, qty: overtime.hoursNew, unit_cents: rate, amount_cents: rate * overtime.hoursNew });
    }
  }

  const catalog = new Map(listAddons(false).map((a) => [a.id, a]));
  const wanted = input.addons && typeof input.addons === "object" && !Array.isArray(input.addons) ? Object.entries(input.addons as Record<string, unknown>) : [];
  for (const [rawId, rawQty] of wanted) {
    const qty = typeof rawQty === "number" && Number.isFinite(rawQty) ? Math.trunc(rawQty) : 0;
    if (qty <= 0) continue;
    const addon = catalog.get(Number(rawId));
    if (!addon || !addon.active) return { error: "One of the add-ons is no longer available. Reload and try again.", status: 400 };
    const q = Math.min(qty, 99);
    items.push({ kind: "addon", addon_id: addon.id, name: addon.name, qty: q, unit_cents: addon.priceCents, amount_cents: addon.priceCents * q });
  }

  const desc = one(input.customDescription, 120);
  const amountText = typeof input.customAmount === "string" ? input.customAmount.trim() : typeof input.customAmount === "number" ? String(input.customAmount) : "";
  if (desc || amountText) {
    const n = Number(amountText.replace(/[$,\s]/g, ""));
    const cents = Number.isFinite(n) ? Math.round(n * 100) : NaN;
    if (!desc || !(cents > 0)) return { error: "The custom line needs both a description and an amount above zero.", status: 400 };
    if (cents > MAX_LINE_CENTS) return { error: "That custom amount is too large.", status: 400 };
    items.push({ kind: "custom", name: desc, qty: 1, unit_cents: cents, amount_cents: cents });
  }
  return { items, totalCents: items.reduce((t, i) => t + i.amount_cents, 0), overtime };
}

export const chargeTypeFor = (items: Item[]) => (items.some((i) => i.kind === "overtime") ? "overage" : items.some((i) => i.kind === "addon") ? "addon" : "custom");
export const needsTotalConfirmation = (totalCents: number) => { const limit = getStudioSettings().closeoutSanityCents; return limit > 0 && totalCents > limit; };

// ---- preview, then charge exactly what was previewed -------------------------------------------------------------------------
// The preview is stored server-side under a random token and "Charge card" submits only the token, so what is charged is exactly what was
// previewed. The token doubles as the charge's dedupe key: a double tap or a resubmitted form can't create a second charge.
const PREVIEW_MS = 3600_000;
export function storePreview(bookingId: number, userEmail: string, built: Built): string {
  const token = crypto.randomBytes(15).toString("base64url");
  db.prepare("DELETE FROM studio_closeout_previews WHERE created_at < ?").run(Date.now() - PREVIEW_MS);
  db.prepare("INSERT INTO studio_closeout_previews (token, booking_id, user_email, built, created_at) VALUES (?, ?, ?, ?, ?)").run(token, bookingId, userEmail, JSON.stringify(built), Date.now());
  return token;
}

export type SubmitResult = { chargeId: number; result: string };
export async function submit(booking: BookingFull, userEmail: string, token: unknown, confirmTotalCents?: number | null): Promise<SubmitResult | Fail> {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{20}$/.test(token)) return { error: "That preview expired. Review the charges again.", status: 410 };
  const row = db.prepare("SELECT booking_id, user_email, built FROM studio_closeout_previews WHERE token = ? AND created_at > ?").get(token, Date.now() - PREVIEW_MS) as { booking_id: number; user_email: string; built: string } | undefined;
  if (!row || row.booking_id !== booking.id) {
    const existing = db.prepare("SELECT id, status FROM studio_charges WHERE dedupe_key = ? AND booking_id = ?").get(`closeout:${token}`, booking.id) as { id: number; status: string } | undefined; // already charged?
    return existing ? { chargeId: existing.id, result: existing.status } : { error: "That preview expired. Review the charges again.", status: 410 };
  }
  if (row.user_email !== userEmail) return { error: "Please build your own preview before charging.", status: 403 };
  const built = JSON.parse(row.built) as Built;
  if (built.totalCents <= 0) return { error: "There is nothing to charge.", status: 400 };
  if (needsTotalConfirmation(built.totalCents) && confirmTotalCents !== built.totalCents) return { error: "The total you re-entered doesn't match. Check the amounts and re-enter the total exactly.", status: 400, code: "confirm_total" };
  const fresh = loadBooking(booking.id);
  if (!fresh || fresh.status !== "confirmed") return { error: "This booking isn't active, so it can't be charged.", status: 409 };
  if (!fresh.stripe_customer_id) return { error: "There is no card on file for this booking (it was booked by phone or walk-in), so it can't be charged here.", status: 409 };

  const chargeId = createCharge(booking.id, chargeTypeFor(built.items), `closeout:${token}`, built.totalCents, built.items, userEmail);
  if (!chargeId) return { error: "Could not record the charge. Nothing was charged. Try again.", status: 500 };
  db.prepare("DELETE FROM studio_closeout_previews WHERE token = ?").run(token); // before the slow part, so a second tap finds the charge instead
  writeEvent("closeout_submitted", booking.id, { by: userEmail, totalCents: built.totalCents, overtime: built.overtime }, userEmail);
  return { chargeId, result: await runOffSession(chargeId) };
}

export const RESULT_MESSAGE: Record<string, { ok: boolean; text: string }> = {
  processing: { ok: true, text: "Charged. The card is being processed and the receipt will be emailed automatically." },
  succeeded: { ok: true, text: "Charged. Receipt emailed." },
  failed: { ok: false, text: "The card was declined. The customer has been emailed a payment link, and the studio has been alerted." },
  retry: { ok: false, text: "Couldn't reach the payment processor. Nothing was charged yet. It will retry automatically and the team has been alerted." },
};

// ---- the day's sessions, and the daily summary --------------------------------------------------------------------------------
export type SessionRow = { id: number; startAt: string; endAt: string; clientName: string; roomName: string; engineerName: string | null; paymentFlag: string; extraCents: number; showTitle: string };
export function sessionsOn(date: string, engineerId: number | null): SessionRow[] {
  const rows = db.prepare(
    `SELECT b.id, b.start_at AS startAt, b.end_at AS endAt, b.client_name AS clientName, r.name AS roomName, e.name AS engineerName, b.payment_flag AS paymentFlag, b.show_title AS showTitle
     FROM studio_bookings b JOIN studio_rooms r ON r.id = b.room_id LEFT JOIN studio_engineers e ON e.id = b.engineer_id
     WHERE b.status = 'confirmed' AND b.start_at >= ? AND b.start_at < ? ${engineerId === null ? "" : "AND b.engineer_id = ?"} ORDER BY b.start_at`,
  ).all(...[`${date} 00:00:00`, `${addDays(date, 1)} 00:00:00`, ...(engineerId === null ? [] : [engineerId])]) as Omit<SessionRow, "extraCents">[];
  return rows.map((r) => ({ ...r, extraCents: extraChargedCents(r.id) }));
}
export const extraChargedCents = (bookingId: number): number =>
  (db.prepare("SELECT COALESCE(SUM(amount_cents), 0) AS n FROM studio_charges WHERE booking_id = ? AND charge_type IN ('overage', 'addon', 'custom') AND status != 'cancelled'").get(bookingId) as { n: number }).n;

// Every close-out charge created on `date` (studio time).
export function chargesOn(date: string): Charge[] {
  return (db.prepare("SELECT * FROM studio_charges WHERE charge_type IN ('overage', 'addon', 'custom') AND created_at >= ? ORDER BY id").all(Date.now() - 48 * 3600_000) as Charge[]).filter((c) => localFromMs(c.created_at).startsWith(date));
}

// Once a day, after the configured hour: one email listing everything charged at close-out. No charges, no email.
export function runDailySummary(): number | false {
  const now = nowLocal(), date = now.slice(0, 10);
  if (Number(now.slice(11, 13)) < getStudioSettings().dailySummaryHour || getSetting("studio_daily_summary_sent") === date) return false;
  setSetting("studio_daily_summary_sent", date);
  const charges = chargesOn(date);
  if (!charges.length) return false;
  mail.dailySummary(date, charges.map((c) => c.id));
  return charges.length;
}
export { getCharge };
