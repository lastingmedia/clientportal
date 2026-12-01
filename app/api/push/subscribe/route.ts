import { guard, json } from "@/lib/guard";
import { saveSubscription } from "@/lib/push";

// The team member's browser asks for Chrome alerts. Team only.
export async function POST(req: Request) {
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => null)) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  if (!b || typeof b.endpoint !== "string" || !b.endpoint.startsWith("https://") || typeof b.keys?.p256dh !== "string" || typeof b.keys?.auth !== "string") return json({ error: "That isn't a browser subscription." }, 400);
  saveSubscription(g.user.email, { endpoint: b.endpoint, keys: { p256dh: b.keys.p256dh, auth: b.keys.auth } });
  return json({ ok: true });
}
