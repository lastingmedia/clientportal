import { db } from "../db";
import { writeEvent } from "./bookings";
import * as mail from "./mail";
import { getStudioSettings } from "./setup";
import { addDays, addMinutes, localToUtcMs, nowLocal } from "./time";

// Session reminder emails to customers, each switchable in Studio setup. Ported from the plugin's reminder sweep:
//   5day        about 5 days before; only if they booked at least 5 days ahead (otherwise they've just had the confirmation)
//   day_before  about 24 hours before; only if they booked at least a day ahead
//   morning     on the day, from the morning hour; only if they booked before that day and the session hasn't started
// Each booking gets each reminder at most once, and a reschedule resets them. A reminder is CLAIMED (its sent-time written, only if still empty)
// before anything is sent, so two overlapping runs, or two processes, can't send it twice. A reminder that is skipped because they booked at short
// notice is claimed too, so it isn't reconsidered every minute.
type Kind = "5day" | "day_before" | "morning";
const COL = { "5day": "reminder_5d_sent_at", day_before: "reminder_sent_at", morning: "reminder_morning_sent_at" } as const;
const DAY = 24 * 3600_000;

export function runReminderSweep(): number {
  const s = getStudioSettings(), now = nowLocal();
  let sent = 0;
  const candidates = (kind: Kind, from: string, to: string) =>
    db.prepare(`SELECT id, start_at, created_at FROM studio_bookings WHERE status = 'confirmed' AND ${COL[kind]} IS NULL AND start_at > ? AND start_at <= ? ORDER BY start_at`).all(from, to) as { id: number; start_at: string; created_at: number }[];
  const send = (b: { id: number }, kind: Kind, really: boolean) => {
    if (!db.prepare(`UPDATE studio_bookings SET ${COL[kind]} = ? WHERE id = ? AND ${COL[kind]} IS NULL`).run(Date.now(), b.id).changes) return; // someone else has it
    if (!really) return;
    mail.reminder(b.id, kind);
    writeEvent("reminder_sent", b.id, { kind }, null);
    sent++;
  };

  if (s.reminder5Day) {
    // the window starts 2 days out, so a late tick never sends "5 days" for tomorrow
    for (const b of candidates("5day", addMinutes(now, 2 * 1440), addMinutes(now, 5 * 1440))) send(b, "5day", b.created_at <= localToUtcMs(b.start_at) - 5 * DAY);
  }
  if (s.reminderDayBefore) {
    for (const b of candidates("day_before", now, addMinutes(now, 1440))) send(b, "day_before", b.created_at <= localToUtcMs(b.start_at) - DAY); // booked less than a day ahead: the confirmation just went out
  }
  if (s.reminderMorning && Number(now.slice(11, 13)) >= s.reminderMorningHour) {
    const today = now.slice(0, 10), midnight = localToUtcMs(`${today} 00:00:00`);
    for (const b of candidates("morning", now, `${addDays(today, 1)} 00:00:00`)) send(b, "morning", b.created_at < midnight);
  }
  return sent;
}
