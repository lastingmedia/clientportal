import { db } from "../db";
import { isConnected } from "./google";
import { lastTick, tickProblem } from "./heartbeat";
import { publicLooks } from "./looks";
import { getStudioDetails, parseRoomIds } from "./setup";
import * as stripe from "./stripe";

// "Is the studio ready for customers?" Everything that would stop, or quietly spoil, an online booking, checked in one place so a setup
// mistake is found here rather than by a customer. `problem` items block booking; `tip` items are worth doing.
export type Check = { level: "problem" | "tip"; text: string };
export type Readiness = { ready: boolean; checks: Check[]; lastTickAt: number | null };

export function readiness(): Readiness {
  const checks: Check[] = [];
  const problem = (text: string) => checks.push({ level: "problem", text });
  const tip = (text: string) => checks.push({ level: "tip", text });

  if (!stripe.isConfigured() || !stripe.isPublishableConfigured() || !stripe.hasWebhookSecret()) problem("Stripe is not fully set up (secret key, publishable key and webhook secret), so online booking is switched off.");
  const rooms = db.prepare("SELECT id, name, hourly_rate_cents AS hourly, half_day_rate_cents AS half, full_day_rate_cents AS fullDay, deposit_percent AS deposit, google_calendar_id AS cal FROM studio_rooms WHERE active = 1 AND public_bookable = 1").all() as { id: number; name: string; hourly: number; half: number; fullDay: number; deposit: number; cal: string }[];
  if (!rooms.length) problem("No studio is open to customers. Open a studio below to take online bookings.");
  const engineers = db.prepare("SELECT id, name, room_ids FROM studio_engineers WHERE active = 1").all() as { id: number; name: string; room_ids: string }[];
  if (!engineers.length) problem("There is no active engineer. Every session needs one, so no times will be offered.");
  const google = isConnected();
  for (const r of rooms) {
    if (!(db.prepare("SELECT 1 FROM studio_availability_rules WHERE room_id = ? AND active = 1").get(r.id))) problem(`${r.name} has no weekly hours, so it offers no times.`);
    if (r.hourly <= 0) problem(`${r.name} has no hourly rate.`);
    else {
      if (r.half <= 0) tip(`${r.name} has no half-day rate, so 4 to 7 hour sessions cannot be booked online.`);
      if (r.fullDay <= 0) tip(`${r.name} has no full-day rate, so 8 hour sessions cannot be booked online.`);
    }
    if (engineers.length && !engineers.some((e) => { const ids = parseRoomIds(e.room_ids); return !ids.length || ids.includes(r.id); })) problem(`No active engineer is cleared to work in ${r.name}, so it offers no times.`);
    if (google && !r.cal) tip(`${r.name} has no Google calendar of its own; bookings use the main studio calendar.`);
  }
  if (engineers.some((e) => !(db.prepare("SELECT 1 FROM studio_engineers WHERE id = ? AND email != ''").get(e.id)))) tip("An engineer has no email, so they cannot see their own sessions in the app or get calendar invites.");
  const d = getStudioDetails();
  if (!d.studioAddress) tip("The studio address is not set. It appears on confirmations, reminders and calendar files.");
  if (!d.notifyEmails) tip("No studio inbox is set, so studio emails go to every admin. Set one under Email and links.");
  if (!d.replyTo) tip("No reply-to address is set, so customers replying to a confirmation reach the sending address.");
  if (!google) tip("Google Calendar is not connected, so outside calendar events do not block times and bookings are not added to the calendar.");
  const t = tickProblem();
  if (t) problem(`Scheduled jobs have not run for ${Math.round(t.silentMs / 3600_000)} hours, so reminders and balance charges are not going out.`);
  if (!publicLooks().length) tip("No studio looks are set up, so customers are not asked which look they want. This is optional.");
  return { ready: !checks.some((c) => c.level === "problem"), checks, lastTickAt: lastTick() };
}
