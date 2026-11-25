import { guard, json } from "@/lib/guard";
import { dashboardFor, deleteUpdate } from "@/lib/dashboard";

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string; uid: string }> }) {
  const { id, uid } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const r = deleteUpdate(id, uid);
  return "error" in r ? json({ error: r.error }, r.status) : json(dashboardFor(g.user, id));
}
