import { clientIp, json } from "@/lib/guard";
import { limited } from "@/lib/ratelimit";
import { statusByToken } from "@/lib/studio/checkout";

export const dynamic = "force-dynamic";

// Polled by the checkout page after the card is confirmed, until the webhook has confirmed the booking.
export async function GET(req: Request) {
  const ip = clientIp(req);
  if (ip && limited(`book-status:${ip}`, 120, 60_000)) return json({ error: "Too many requests." }, 429);
  const s = statusByToken(new URL(req.url).searchParams.get("token"));
  return s ? json(s) : json({ error: "Booking not found." }, 404);
}
