import { guard, json } from "@/lib/guard";
import { removeSubscription } from "@/lib/push";

// Turns Chrome alerts off for this browser.
export async function POST(req: Request) {
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as { endpoint?: unknown };
  if (typeof b.endpoint === "string") removeSubscription(b.endpoint);
  return json({ ok: true });
}
