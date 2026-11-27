import { guard, json } from "@/lib/guard";
import { deleteEngineer, listEngineers, updateEngineer } from "@/lib/studio/setup";

// An engineer who has worked bookings is switched off ({ active: false }), not deleted: past bookings name them. DELETE only works for one with no bookings.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const g = await guard(req, { write: true, admin: true });
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => ({}));
  const r = updateEngineer(id, b && typeof b === "object" ? b : {});
  return "error" in r ? json({ error: r.error }, r.status) : json(listEngineers());
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const g = await guard(req, { write: true, admin: true });
  if ("error" in g) return g.error;
  const r = deleteEngineer(id);
  return "error" in r ? json({ error: r.error }, r.status) : json(listEngineers());
}
