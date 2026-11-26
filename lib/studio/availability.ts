import { db } from "../db";
import { busyBlocks, calendarForRoom, clean, subtractInterval } from "./google";
import { getStudioSettings, parseRoomIds } from "./setup";
import { addDays, addMinutes, combine, dowOf, nowLocal, todayLocal } from "./time";

// The scheduling engine, ported from the WordPress plugin's LMB_Availability. ONE source of availability per studio, used by
// every booking path. A studio slot is free when none of these overlap it, including the buffer after every booking:
// confirmed bookings, pending bookings whose hold hasn't expired, and blackouts. A slot is only OFFERED when an active
// engineer cleared for that studio is free for the session plus buffer as well.
// Checking here is advisory for display; the authoritative check runs again inside the write transaction (see bookings.ts).
// Outside events on the studio's and the engineer's Google calendars block time too (see google.ts): read from a cache that whoever is about to
// compute availability refreshes first with `await refreshBusy()`, because this engine is synchronous.
export const BOOKING_HORIZON_DAYS = 60;

export type Room = { id: number; name: string; hourly_rate_cents: number; half_day_rate_cents: number; full_day_rate_cents: number; deposit_percent: number; min_notice_hours: number; session_increment_minutes: number; public_bookable: number; active: number; google_calendar_id: string };
type EngineerRow = { id: number; room_ids: string; calendar_id: string };
type Block = { start: string; end: string };
type Ctx = { buffer: number; bookings: (Block & { roomId: number; engineerId: number })[]; blackouts: (Block & { roomId: number })[]; engineers: EngineerRow[]; google: Map<string, Block[]>; excluded: Block | null };

export type Audience = "public" | "staff";
export type SlotArgs = { audience?: Audience; excludeBookingId?: number; engineerId?: number; requireEngineer?: boolean };
export type SlotResult = { ok: true; engineerId: number } | { ok: false; reason: string };

export const getRoom = (id: number) => db.prepare("SELECT * FROM studio_rooms WHERE id = ?").get(id) as Room | undefined;

const overlaps = (aStart: string, aEnd: string, bStart: string, bEnd: string) => aStart < bEnd && bStart < aEnd;

// SQL for "this booking currently holds its time": confirmed, or a checkout whose hold hasn't expired.
export const HOLDING_SQL = "(status = 'confirmed' OR (status = 'pending' AND hold_expires_at > ?))";

function context(from: string, to: string, excludeBookingId = 0): Ctx {
  const buffer = getStudioSettings().bufferMinutes;
  const now = nowLocal();
  // widen by the buffer on both sides so a booking that ended just before the range still contributes its trailing buffer
  const f = addMinutes(from, -(buffer + 1440)), t = addMinutes(to, buffer + 1440);
  const bookings = (db.prepare(`SELECT room_id, engineer_id, start_at, end_at FROM studio_bookings WHERE id != ? AND start_at < ? AND end_at > ? AND ${HOLDING_SQL}`).all(excludeBookingId, t, f, now) as { room_id: number; engineer_id: number | null; start_at: string; end_at: string }[])
    .map((r) => ({ roomId: r.room_id, engineerId: r.engineer_id ?? 0, start: r.start_at, end: addMinutes(r.end_at, buffer) })); // every booking blocks the buffer after it, in its studio and on its engineer
  const blackouts = (db.prepare("SELECT room_id, start_at, end_at FROM studio_blackouts WHERE start_at < ? AND end_at > ?").all(t, f) as { room_id: number | null; start_at: string; end_at: string }[])
    .map((r) => ({ roomId: r.room_id ?? 0, start: r.start_at, end: r.end_at }));
  const engineers = db.prepare("SELECT id, room_ids, calendar_id FROM studio_engineers WHERE active = 1 ORDER BY priority, id").all() as EngineerRow[];
  // the booking being moved must not be blocked by its own Google event
  const ex = excludeBookingId ? (db.prepare("SELECT start_at, end_at FROM studio_bookings WHERE id = ?").get(excludeBookingId) as { start_at: string; end_at: string } | undefined) : undefined;
  return { buffer, bookings, blackouts, engineers, google: new Map(), excluded: ex ? { start: ex.start_at, end: ex.end_at } : null };
}

const googleBusy = (c: Ctx, calendarId: string): Block[] => {
  const id = clean(calendarId);
  if (!id) return [];
  let blocks = c.google.get(id);
  if (!blocks) { blocks = busyBlocks(id); if (c.excluded) blocks = subtractInterval(blocks, c.excluded.start, c.excluded.end); c.google.set(id, blocks); }
  return blocks;
};

const roomIsFree = (c: Ctx, room: Room, start: string, endBuf: string) =>
  !c.bookings.some((b) => b.roomId === room.id && overlaps(start, endBuf, b.start, b.end)) &&
  !c.blackouts.some((b) => (b.roomId === 0 || b.roomId === room.id) && overlaps(start, endBuf, b.start, b.end)) &&
  !googleBusy(c, calendarForRoom(room)).some((b) => overlaps(start, endBuf, b.start, b.end));

// an engineer's personal events count as busy (free/busy only: no details are ever read)
const engineerIsFree = (c: Ctx, e: EngineerRow, start: string, endBuf: string) =>
  !c.bookings.some((b) => b.engineerId === e.id && overlaps(start, endBuf, b.start, b.end)) && !googleBusy(c, e.calendar_id).some((b) => overlaps(start, endBuf, b.start, b.end));
const canRunRoom = (e: EngineerRow, roomId: number) => { const ids = parseRoomIds(e.room_ids); return !ids.length || ids.includes(roomId); }; // no list = every studio

// Active engineers cleared for this studio and free for the whole session plus buffer, in assignment-priority order.
const freeEngineers = (c: Ctx, room: Room, start: string, endBuf: string) => c.engineers.filter((e) => canRunRoom(e, room.id) && engineerIsFree(c, e, start, endBuf));

const rulesByDay = (roomId: number) => {
  const by = new Map<number, { start_time: string; end_time: string }[]>();
  for (const r of db.prepare("SELECT day_of_week, start_time, end_time FROM studio_availability_rules WHERE room_id = ? AND active = 1").all(roomId) as { day_of_week: number; start_time: string; end_time: string }[]) by.set(r.day_of_week, [...(by.get(r.day_of_week) ?? []), r]);
  return by;
};
function fitsRules(rules: ReturnType<typeof rulesByDay>, start: string, end: string): boolean {
  const day = start.slice(0, 10);
  return (rules.get(dowOf(day)) ?? []).some((r) => start >= combine(day, r.start_time) && end <= combine(day, r.end_time));
}

const roomAllowedFor = (room: Room | undefined, audience: Audience): room is Room => !!room && !!room.active && (audience === "staff" || !!room.public_bookable);

// Can this exact slot be booked right now? 'public' also enforces the studio's weekly hours and minimum notice; 'staff'
// (walk-ins, reschedules, approvals) skips those but never double-books. `excludeBookingId` is the booking being moved.
export function checkSlot(roomId: number, start: string, end: string, args: SlotArgs = {}): SlotResult {
  const audience = args.audience ?? "public", requireEngineer = args.requireEngineer !== false;
  const room = getRoom(roomId);
  if (!roomAllowedFor(room, audience)) return { ok: false, reason: "studio_not_available" };
  if (end <= start) return { ok: false, reason: "invalid_time" };
  const now = nowLocal();
  if (audience === "public") {
    if (start < addMinutes(now, room.min_notice_hours * 60)) return { ok: false, reason: "too_soon" };
    if (!fitsRules(rulesByDay(room.id), start, end)) return { ok: false, reason: "outside_hours" };
  } else if (start < addMinutes(now, -12 * 60)) return { ok: false, reason: "in_past" };

  const c = context(start, end, args.excludeBookingId ?? 0);
  const endBuf = addMinutes(end, c.buffer);
  if (!roomIsFree(c, room, start, endBuf)) return { ok: false, reason: "studio_busy" };
  if (!requireEngineer) return { ok: true, engineerId: 0 };
  const free = freeEngineers(c, room, start, endBuf);
  if (args.engineerId) return free.some((e) => e.id === args.engineerId) ? { ok: true, engineerId: args.engineerId } : { ok: false, reason: "engineer_busy" };
  return free.length ? { ok: true, engineerId: free[0].id } : { ok: false, reason: "no_engineer" };
}

// Engineers who could take this booking's slot, for the reassign dropdown. The booking itself is excluded so its own hold on
// its current engineer doesn't hide that engineer.
export function engineersFreeForBooking(booking: { id: number; room_id: number; start_at: string; end_at: string }): number[] {
  const room = getRoom(booking.room_id);
  if (!room) return [];
  const c = context(booking.start_at, booking.end_at, booking.id);
  return freeEngineers(c, room, booking.start_at, addMinutes(booking.end_at, c.buffer)).map((e) => e.id);
}

export type Slot = { start: string; end: string };

// Open booking slots for a studio between two dates (inclusive, "YYYY-MM-DD"), inside its weekly hours, past minimum notice,
// free of bookings and blackouts, and with a free engineer. Never further out than the booking horizon.
export function getSlots(roomId: number, fromDate = "", toDate = "", args: SlotArgs & { durationMinutes?: number } = {}): Slot[] {
  const audience = args.audience ?? "public", requireEngineer = args.requireEngineer !== false;
  const room = getRoom(roomId);
  if (!roomAllowedFor(room, audience)) return [];
  const duration = Math.max(1, args.durationMinutes ?? room.session_increment_minutes);
  const step = Math.max(1, room.session_increment_minutes);
  const now = nowLocal();
  const earliest = addMinutes(now, room.min_notice_hours * 60);
  const horizon = addMinutes(now, BOOKING_HORIZON_DAYS * 1440);
  const rangeStart = fromDate ? combine(fromDate, "00:00") : combine(todayLocal(), "00:00");
  let rangeEnd = toDate ? combine(toDate, "23:59") : horizon; // the end date is inclusive, so its bound is end of day
  if (rangeEnd > horizon) rangeEnd = horizon;
  if (rangeEnd < rangeStart) return [];

  const c = context(rangeStart, rangeEnd, args.excludeBookingId ?? 0);
  const rules = rulesByDay(room.id);
  const slots: Slot[] = [];
  for (let day = rangeStart.slice(0, 10); day <= rangeEnd.slice(0, 10); day = addDays(day, 1)) {
    for (const rule of rules.get(dowOf(day)) ?? []) {
      const windowEnd = combine(day, rule.end_time);
      // candidate starts step by the room's increment; a candidate is valid only if the whole requested duration fits the window
      for (let s = combine(day, rule.start_time); addMinutes(s, duration) <= windowEnd; s = addMinutes(s, step)) {
        if (s < earliest || s < rangeStart || s > rangeEnd) continue;
        const e = addMinutes(s, duration), endBuf = addMinutes(e, c.buffer);
        if (roomIsFree(c, room, s, endBuf) && (!requireEngineer || freeEngineers(c, room, s, endBuf).length)) slots.push({ start: s, end: e });
      }
    }
  }
  return slots.sort((a, b) => a.start.localeCompare(b.start));
}

// First date on or after `fromDate` with at least one open slot, or "" when the whole horizon is full.
export function nextAvailableDate(roomId: number, fromDate: string, args: SlotArgs & { durationMinutes?: number } = {}): string {
  const today = todayLocal();
  const horizon = addDays(today, BOOKING_HORIZON_DAYS);
  let cursor = fromDate < today ? today : fromDate;
  while (cursor <= horizon) {
    const chunkEnd = addDays(cursor, 13);
    const slots = getSlots(roomId, cursor, chunkEnd, args);
    if (slots.length) return slots[0].start.slice(0, 10);
    cursor = addDays(chunkEnd, 1);
  }
  return "";
}

export const REASON_TEXT: Record<string, string> = {
  studio_not_available: "That studio isn't available.",
  invalid_time: "The end must be after the start.",
  too_soon: "That's sooner than this studio allows booking.",
  outside_hours: "That's outside the studio's open hours.",
  in_past: "That time has already passed.",
  studio_busy: "The studio is already booked or blocked then (a buffer applies after each session).",
  engineer_busy: "That engineer isn't free for that time.",
  no_engineer: "No engineer is free for that time.",
};
