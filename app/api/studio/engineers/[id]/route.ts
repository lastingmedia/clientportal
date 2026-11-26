import { guard, json } from "@/lib/guard";
import { listEngineers, updateEngineer } from "@/lib/studio/setup";

// Engineers are switched off, not deleted (past bookings name them): { active: false }.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => ({}));
  const r = updateEngineer(id, b && typeof b === "object" ? b : {});
  return "error" in r ? json({ error: r.error }, r.status) : json(listEngineers());
}
