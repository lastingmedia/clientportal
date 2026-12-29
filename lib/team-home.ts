import { listBookings } from "./studio/bookings";
import { sessionsOn, type SessionRow } from "./studio/closeout";
import { addDays, todayLocal } from "./studio/time";
import type { AttentionItem } from "@/components/team-home";

export type UpcomingSession = { id: number; startAt: string; endAt: string; clientName: string; roomName: string; showTitle: string | null; paymentFlag: string };
export type UpcomingDay = { date: string; sessions: UpcomingSession[] };

// The next 14 days after today. Only dates with at least one live booking are returned.
export function upcomingDays(today: string, days = 14): UpcomingDay[] {
  const from = addDays(today, 1), to = addDays(today, days);
  const byDate = new Map<string, UpcomingSession[]>();
  for (const b of listBookings({ from, to })) {
    const date = b.startAt.slice(0, 10);
    if (!byDate.has(date)) byDate.set(date, []);
    byDate.get(date)!.push({ id: b.id, startAt: b.startAt, endAt: b.endAt, clientName: b.clientName, roomName: b.roomName, showTitle: b.showTitle ?? null, paymentFlag: b.paymentFlag ?? "" });
  }
  return [...byDate].map(([date, sessions]) => ({ date, sessions }));
}

// What the team and admins see first: today's sessions, the next 14 days, bookings with money still owed, and checkouts not yet paid.
export function teamHomeData(): { sessions: (SessionRow & { extraCents: number })[]; upcoming: UpcomingDay[]; attention: AttentionItem[]; awaiting: AttentionItem[] } {
  const today = todayLocal();
  const sessions = sessionsOn(today);
  const upcoming = upcomingDays(today);
  const attention = listBookings({ unpaid: true }).slice(0, 12).map((b) => ({
    id: b.id,
    text: b.clientName,
    detail: `${b.roomName}${b.paymentFlag === "balance_unpaid" ? " · balance unpaid" : " · charge unpaid"}`,
    startAt: b.startAt,
  }));
  const awaiting = listBookings({ from: today }).filter((b) => b.status === "pending" && !b.holdExpired).slice(0, 12).map((b) => ({
    id: b.id,
    text: b.clientName,
    detail: `${b.roomName} · checkout started, not yet paid`,
    startAt: b.startAt,
  }));
  return { sessions, upcoming, attention, awaiting };
}
