import { guard, json } from "@/lib/guard";
import { paymentStatus, saveKeys, setActiveMode, type Mode } from "@/lib/studio/stripe";

// Stripe keys and the active mode. Admin only. Key values are written here and never returned: GET gives only masked hints.
export async function GET(req: Request) {
  const g = await guard(req, { admin: true });
  if ("error" in g) return g.error;
  return json(paymentStatus());
}

// { mode?: "test" | "live", keys?: { test?: {secret, publishable, webhook}, live?: {...} } }
// A blank key field leaves the stored key alone, so the admin can change one key without retyping the others.
export async function PUT(req: Request) {
  const g = await guard(req, { write: true, admin: true });
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as { mode?: string; keys?: Record<string, { secret?: string; publishable?: string; webhook?: string }> };
  for (const m of ["test", "live"] as Mode[]) {
    const k = b.keys?.[m];
    if (k && typeof k === "object") {
      for (const v of [k.secret, k.publishable, k.webhook]) if (v !== undefined && typeof v !== "string") return json({ error: "Keys must be text." }, 400);
      saveKeys(m, { secret: k.secret, publishable: k.publishable, webhook: k.webhook });
    }
  }
  if (b.mode !== undefined) {
    if (b.mode !== "test" && b.mode !== "live") return json({ error: "Mode must be test or live." }, 400);
    if (b.mode === "live" && !paymentStatus().live.secretSet) return json({ error: "Save the live secret key before switching to live." }, 400);
    setActiveMode(b.mode);
  }
  return json(paymentStatus());
}
