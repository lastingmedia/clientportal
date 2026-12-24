import { listBookings } from "./studio/bookings";
import { sessionsOn, type SessionRow } from "./studio/closeout";
import { todayLocal } from "./studio/time";
import type { AttentionItem } from "@/components/team-home";

// What the team and admins see first: today's sessions, bookings with money still owed, and checkouts not yet paid.
export function teamHomeData(): { sessions: (SessionRow & { extraCents: number })[]; attention: AttentionItem[]; awaiting: AttentionItem[] } {
  const today = todayLocal();
  const sessions = sessionsOn(today);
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
  return { sessions, attention, awaiting };
}
