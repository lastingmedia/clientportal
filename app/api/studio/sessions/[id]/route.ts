import { guard, json } from "@/lib/guard";
import { canCloseOut } from "@/lib/studio/access";
import { getBookingView, loadBooking } from "@/lib/studio/bookings";
import { chargesFor, describe } from "@/lib/studio/charges";
import { listAddons, overtimeHoursAlreadyCharged } from "@/lib/studio/closeout";
import { getStudioSettings } from "@/lib/studio/setup";

// One session for close-out. A session that isn't yours looks exactly like one that doesn't exist.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const g = await guard(req, { owner: true });
  if ("error" in g) return g.error;
  const b = loadBooking(id);
  if (!b || !canCloseOut(g.user, b)) return json({ error: "not found" }, 404);
  const s = getStudioSettings();
  const reason = b.status !== "confirmed" ? "This booking isn't active, so it can't be charged." : !b.stripe_customer_id ? "No card on file for this booking (booked by phone or walk-in), so extras can't be charged here. Send the client a Stripe payment link instead." : "";
  return json({
    booking: getBookingView(id), notes: b.notes, showDescription: b.show_description,
    charges: chargesFor(id).map((c) => ({ id: c.id, type: c.charge_type, description: describe(c), amountCents: c.amount_cents, status: c.status, createdBy: c.created_by })),
    addons: listAddons(true),
    overtime: { rateCents: s.overtimeRateCents, thresholdMinutes: s.overtimeThresholdMinutes, alreadyHours: overtimeHoursAlreadyCharged(id), bookedEnd: b.end_at },
    canCharge: { ok: !reason, reason }, sanityCents: s.closeoutSanityCents,
  });
}
