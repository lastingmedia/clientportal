import { guard, json } from "@/lib/guard";
import { canCloseOut } from "@/lib/studio/access";
import { loadBooking } from "@/lib/studio/bookings";
import { RESULT_MESSAGE, submit } from "@/lib/studio/closeout";

// Charges exactly what was previewed (the body carries only the token). A repeated tap returns the same charge.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const b = loadBooking(id);
  if (!b || !canCloseOut(g.user, b)) return json({ error: "not found" }, 404);
  const body = await req.json().catch(() => ({}));
  const confirm = typeof body?.confirmTotalCents === "number" && Number.isInteger(body.confirmTotalCents) ? body.confirmTotalCents : null;
  const r = await submit(b, g.user.email, body?.token, confirm);
  if ("error" in r) return json({ error: r.error, code: r.code }, r.status);
  const m = RESULT_MESSAGE[r.result] ?? { ok: true, text: "Submitted." };
  return json({ chargeId: r.chargeId, result: r.result, ok: m.ok, message: m.text });
}
