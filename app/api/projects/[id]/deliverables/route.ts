import { guard, json } from "@/lib/guard";
import { addDeliverable, dashboardFor } from "@/lib/dashboard";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => ({}));
  const r = addDeliverable(id, b && typeof b === "object" ? b : {});
  return "error" in r ? json({ error: r.error }, r.status) : json(dashboardFor(g.user, id), 201);
}
