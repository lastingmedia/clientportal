import { clientIp, json } from "@/lib/guard";
import { limited } from "@/lib/ratelimit";
import { verifyBookingPayment } from "@/lib/studio/charges";
import { loadBookingByToken } from "@/lib/studio/bookings";
import { statusByToken } from "@/lib/studio/checkout";

export const dynamic = "force-dynamic";

// When each booking's payment was last checked with Stripe from here (at most every 8 seconds per booking).
const lastCheck = new Map<string, number>();

// Polled by the checkout page after the card is confirmed, until the booking is confirmed. The webhook normally confirms it; if the webhook
// has not arrived yet (or cannot reach this server), ask Stripe directly. This is the same check the team's "Verify payment" runs.
export async function GET(req: Request) {
  const ip = clientIp(req);
  if (ip && limited(`book-status:${ip}`, 120, 60_000)) return json({ error: "Too many requests." }, 429);
  const token = new URL(req.url).searchParams.get("token");
  const b = typeof token === "string" ? loadBookingByToken(token) : undefined;
  if (token && b && b.status === "pending" && b.booking_type === "public" && Date.now() - (lastCheck.get(token) ?? 0) > 8_000) {
    if (lastCheck.size > 5_000) lastCheck.clear();
    lastCheck.set(token, Date.now());
    await verifyBookingPayment(b.id, "checkout page").catch(() => null);
  }
  const s = statusByToken(token);
  return s ? json(s) : json({ error: "Booking not found." }, 404);
}
