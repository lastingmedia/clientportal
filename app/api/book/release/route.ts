import { clientIp, json, sameOrigin } from "@/lib/guard";
import { limited } from "@/lib/ratelimit";
import { releaseCheckout } from "@/lib/studio/checkout";

export const dynamic = "force-dynamic";

// "Start over" on the payment step: frees the held time and cancels the unpaid payment. The booking's token is the credential.
export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "forbidden" }, 403);
  const ip = clientIp(req);
  if (ip && limited(`book-release:${ip}`, 60, 3600_000)) return json({ error: "Too many requests." }, 429);
  const b = await req.json().catch(() => null);
  const ok = await releaseCheckout((b as { token?: unknown } | null)?.token);
  return ok ? json({ released: true }) : json({ error: "That booking can't be released." }, 404);
}
