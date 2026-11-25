import { guard, json } from "@/lib/guard";
import { addUpdate, dashboardFor } from "@/lib/dashboard";

// team only: a short status note the client sees on the dashboard
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => ({}));
  const r = addUpdate(id, b?.body, g.user.email);
  return "error" in r ? json({ error: r.error }, r.status) : json(dashboardFor(g.user, id), 201);
}
