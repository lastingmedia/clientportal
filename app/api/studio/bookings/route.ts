import { guard, json } from "@/lib/guard";
import { createWalkin } from "@/lib/studio/bookings";
import * as mail from "@/lib/studio/mail";
import { bookingWithPayments, listBookingsWithPayments } from "@/lib/studio/checkout";
import { refreshBusy } from "@/lib/studio/google";
import { kickCalendarSync } from "@/lib/studio/sync";
import { normDate } from "@/lib/studio/time";

export async function GET(req: Request) {
  const g = await guard(req, { admin: true });
  if ("error" in g) return g.error;
  const q = new URL(req.url).searchParams;
  const from = q.get("from") ? normDate(q.get("from")) : undefined, to = q.get("to") ? normDate(q.get("to")) : undefined;
  if (from === null || to === null) return json({ error: "Dates look like 2026-12-31" }, 400);
  const roomId = q.get("roomId") ? Number(q.get("roomId")) : undefined;
  return json(listBookingsWithPayments({ from, to, roomId: Number.isInteger(roomId) ? roomId : undefined, includeClosed: q.get("closed") === "1" }));
}

// A booking entered by the team. Claims the studio under the write transaction, so it can't double-book.
export async function POST(req: Request) {
  const g = await guard(req, { write: true, admin: true });
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => ({}));
  await refreshBusy();
  const r = createWalkin(b && typeof b === "object" ? b : {}, g.user.email);
  if ("error" in r) return json({ error: r.error, reason: r.reason }, r.status);
  kickCalendarSync(); // onto the studio's Google calendar
  mail.bookingConfirmed(r.id, null, true); // the client gets their confirmation; the team entered it, so no team copy
  return json(bookingWithPayments(r.id), 201);
}
