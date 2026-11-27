import { guard, json } from "@/lib/guard";
import { getCharge, refund, resendPaymentLink, voidCharge } from "@/lib/studio/charges";
import { bookingWithPayments } from "@/lib/studio/checkout";

// Team only. { action: "refund", amountCents? } refunds a paid charge (all that is left unless an amount is given);
// { action: "void" } stops chasing an unpaid one (settled another way, or written off).
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const g = await guard(req, { write: true, admin: true });
  if ("error" in g) return g.error;
  const c = getCharge(id);
  if (!c) return json({ error: "not found" }, 404);
  const b = await req.json().catch(() => ({}));
  if (b?.action === "refund") {
    const amount = b.amountCents === undefined ? 0 : b.amountCents;
    if (!Number.isInteger(amount) || amount < 0) return json({ error: "amountCents must be a whole number of cents" }, 400);
    const r = await refund(id, amount, g.user.email);
    if (!r.ok) return json({ error: r.error }, 409);
  } else if (b?.action === "void") {
    if (!(await voidCharge(id, typeof b.reason === "string" ? b.reason.slice(0, 200) : ""))) return json({ error: "Only an unpaid charge can be voided." }, 409);
  } else if (b?.action === "resend_link") {
    const r = await resendPaymentLink(id, g.user.email);
    if (!r.ok) return json({ error: r.error }, 409);
  } else return json({ error: "action must be refund, void or resend_link" }, 400);
  return json(bookingWithPayments(c.booking_id));
}
