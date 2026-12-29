import { listBookings } from "./studio/bookings";
import { db } from "./db";
import { eventsBetween, type CalendarEvent } from "./studio/google";
import { importHandMadeEvents } from "./studio/import-calendar";
import { paymentSummary } from "./studio/charges";
import { dollars } from "./studio/pricing";
import { addDays, todayLocal } from "./studio/time";
import type { AttentionItem } from "@/components/team-home";

// A session on the home screen. It comes from a studio calendar event; when the event was made by the booking sync, the row also
// links to the booking and carries its payment flag. Events made by hand on a calendar show as they are, without a link into the app.
export type HomeSession = { key: string; startAt: string; endAt: string; allDay: boolean; clientName: string; roomName: string; paymentFlag: string; href: string | null; bookingId: number | null; status: string; priceLabel: string | null };
export type UpcomingDay = { date: string; sessions: HomeSession[] };

// Calendar titles are "Studio B — Blurry Creatures" (written by the booking sync). Anything else is shown as it is.
export const clientFromTitle = (summary: string) => {
  const i = summary.indexOf(" — ");
  const name = (i >= 0 ? summary.slice(i + 3) : summary).trim();
  return name || "Untitled event";
};

// Bookings that were put on a calendar, keyed by their Google event ID.
type Booked = { id: number; paymentFlag: string; status: string; amount: number; type: string };
function bookingsByEvent(): Map<string, Booked> {
  const rows = db.prepare("SELECT id, google_event_id AS eventId, payment_flag AS paymentFlag, status, amount_due_cents AS amount, booking_type AS type FROM studio_bookings WHERE google_event_id IS NOT NULL AND status IN ('confirmed', 'pending')").all() as (Booked & { eventId: string })[];
  return new Map(rows.map((r) => [r.eventId, { id: r.id, paymentFlag: r.paymentFlag ?? "", status: r.status, amount: r.amount, type: r.type }]));
}

function toSession(e: CalendarEvent, booked: Map<string, Booked>): HomeSession {
  const b = booked.get(e.eventId);
  const paid = b ? paymentSummary(b.id).paidCents : 0;
  return {
    key: `${e.calendarId}|${e.start}|${e.summary}`,
    startAt: e.start, endAt: e.end, allDay: e.allDay,
    clientName: clientFromTitle(e.summary), roomName: e.roomName,
    paymentFlag: b?.paymentFlag ?? "",
    href: b ? `/studio/session/${b.id}` : e.link,
    bookingId: b?.id ?? null,
    status: b?.status ?? "confirmed",
    priceLabel: b ? (b.type === "walkin" ? `${dollars(b.amount)}, paid outside` : `${dollars(b.amount)}, paid ${dollars(paid)}`) : null,
  };
}

// Today's sessions and the next 14 days, all read from the studio Google Calendars in one request per calendar.
// The upcoming list has only dates with at least one event.
export async function homeSessions(today: string, days = 14): Promise<{ today: HomeSession[]; upcoming: UpcomingDay[]; problems: string[] }> {
  const { events, problems } = await eventsBetween(today, addDays(today, days));
  importHandMadeEvents(events); // hand-added sessions become bookings, so they link the same way
  const booked = bookingsByEvent();
  const todayList: HomeSession[] = [];
  const byDate = new Map<string, HomeSession[]>();
  for (const e of events) {
    const s = toSession(e, booked);
    const date = e.start.slice(0, 10);
    if (date === today) { todayList.push(s); continue; }
    if (!byDate.has(date)) byDate.set(date, []);
    byDate.get(date)!.push(s);
  }
  return { today: todayList, upcoming: [...byDate].map(([date, sessions]) => ({ date, sessions })), problems };
}

// What the team and admins see first: today's sessions and the next 14 days (both from the calendars), bookings with money still owed, and checkouts not yet paid.
export async function teamHomeData(): Promise<{ sessions: HomeSession[]; upcoming: UpcomingDay[]; upcomingProblems: string[]; attention: AttentionItem[]; awaiting: AttentionItem[] }> {
  const today = todayLocal();
  const cal = await homeSessions(today);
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
  return { sessions: cal.today, upcoming: cal.upcoming, upcomingProblems: cal.problems, attention, awaiting };
}
