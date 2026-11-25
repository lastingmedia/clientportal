import { guard, json } from "@/lib/guard";
import { dashboardFor, updateDashboard } from "@/lib/dashboard";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req);
  if ("error" in g) return g.error;
  const d = dashboardFor(g.user, id);
  return d ? json(d) : json({ error: "not found" }, 404);
}

// team only: stage and dates
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => ({}));
  const r = updateDashboard(id, b && typeof b === "object" ? b : {});
  return "error" in r ? json({ error: r.error }, r.status) : json(dashboardFor(g.user, id));
}
