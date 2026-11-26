import { clientIp, json } from "@/lib/guard";
import { limited } from "@/lib/ratelimit";
import { getSlots, nextAvailableDate } from "@/lib/studio/availability";
import { refreshBusy } from "@/lib/studio/google";
import { MAX_HOURS, MIN_HOURS, publicRooms } from "@/lib/studio/checkout";
import { addDays, normDate, todayLocal } from "@/lib/studio/time";

export const dynamic = "force-dynamic";
const WINDOW_DAYS = 21;

// Open times a customer may book: only studios open to the public, inside their weekly hours, past minimum notice, with a free engineer.
export async function GET(req: Request) {
  const ip = clientIp(req);
  if (ip && limited(`book-slots:${ip}`, 180, 60_000)) return json({ error: "Too many requests. Please wait a moment." }, 429);
  const q = new URL(req.url).searchParams;
  const rooms = publicRooms();
  const room = rooms.find((r) => r.id === Number(q.get("room"))) ?? (q.get("room") ? undefined : rooms[0]);
  if (!room) return json({ error: "Booking is temporarily unavailable. Please contact us directly." }, 404);
  const from = q.get("from") ? normDate(q.get("from")) : todayLocal();
  const to = q.get("to") ? normDate(q.get("to")) : from && addDays(from, WINDOW_DAYS - 1);
  if (!from || !to) return json({ error: "Dates look like 2026-12-31" }, 400);
  const hours = Number(q.get("duration"));
  const duration = Number.isInteger(hours) && hours >= MIN_HOURS && hours <= MAX_HOURS ? hours : MIN_HOURS;
  await refreshBusy(); // outside events on the studio and engineer calendars block times
  const args = { audience: "public" as const, durationMinutes: duration * 60 };
  const slots = getSlots(room.id, from, to < addDays(from, 31) ? to : addDays(from, 31), args);
  // an empty range says when the next opening is, so an empty month never reads as "booked out for good"
  return json({ slots, nextAvailable: slots.length ? "" : nextAvailableDate(room.id, addDays(to, 1), args) });
}
