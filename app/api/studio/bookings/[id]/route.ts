import { guard, json } from "@/lib/guard";
import { cancelBooking, freeEngineerIds, getBookingView, reassignEngineer, rescheduleBooking } from "@/lib/studio/bookings";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const g = await guard(req, { owner: true });
  if ("error" in g) return g.error;
  const b = getBookingView(id);
  return b ? json({ ...b, freeEngineerIds: freeEngineerIds(id) }) : json({ error: "not found" }, 404);
}

// { action: "cancel", forceRefund? } | { action: "reschedule", startAt } | { action: "reassign", engineerId }
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => ({}));
  const by = g.user.email;
  let r: { error: string; status: number; reason?: string } | object;
  if (b?.action === "cancel") r = cancelBooking(id, by, typeof b.forceRefund === "boolean" ? b.forceRefund : undefined);
  else if (b?.action === "reschedule") r = rescheduleBooking(id, b.startAt, by, "staff");
  else if (b?.action === "reassign") r = reassignEngineer(id, b.engineerId, by);
  else return json({ error: "action must be cancel, reschedule or reassign" }, 400);
  if ("error" in r) return json({ error: r.error, reason: "reason" in r ? r.reason : undefined }, r.status);
  return json({ ...getBookingView(id), result: r });
}
