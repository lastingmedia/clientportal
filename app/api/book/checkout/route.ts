import { clientIp, json, sameOrigin } from "@/lib/guard";
import { normEmail } from "@/lib/auth";
import { limited } from "@/lib/ratelimit";
import { createPublicCheckout } from "@/lib/studio/checkout";
import { PAUSED_MESSAGE, studioPaused } from "@/lib/studio/live";

export const dynamic = "force-dynamic";

// A customer holds a slot and starts paying. The browser never sends an amount; the booking's token (not its id) is the only reference returned.
export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "forbidden" }, 403);
  if (studioPaused()) return json({ error: PAUSED_MESSAGE }, 503);
  const ip = clientIp(req);
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== "object") return json({ error: "Bad request" }, 400);
  const email = normEmail((b as { clientEmail?: unknown }).clientEmail);
  // generous for people, tight for abuse: a held slot blocks real customers, and every checkout talks to Stripe
  if ((ip && limited(`book-checkout:${ip}`, 20, 3600_000)) || (email && limited(`book-checkout-email:${email}`, 8, 3600_000)) || limited("book-checkout:all", 300, 3600_000)) return json({ error: "Too many attempts. Please try again later." }, 429);
  const r = await createPublicCheckout(b, ip ?? "");
  if ("error" in r) return json({ error: r.error, reason: r.reason }, r.status);
  return json({ clientSecret: r.clientSecret, manageToken: r.manageToken, amountCents: r.amountCents, paidInFull: r.paidInFull }, 201);
}
