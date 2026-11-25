import { guard, json } from "@/lib/guard";
import { dashboardFor, deleteDeliverable, updateDeliverable, viewable } from "@/lib/dashboard";

// The team can change anything; a client's person may only approve a deliverable that is ready (the rule lives in updateDeliverable).
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string; did: string }> }) {
  const { id, did } = await params;
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  if (!viewable(g.user, id)) return json({ error: "not found" }, 404);
  const b = await req.json().catch(() => ({}));
  const r = updateDeliverable(g.user, id, did, b && typeof b === "object" ? b : {});
  return "error" in r ? json({ error: r.error }, r.status) : json(dashboardFor(g.user, id));
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string; did: string }> }) {
  const { id, did } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const r = deleteDeliverable(id, did);
  return "error" in r ? json({ error: r.error }, r.status) : json(dashboardFor(g.user, id));
}
