import { guard, json } from "@/lib/guard";
import { listAddons, saveAddon } from "@/lib/studio/closeout";

// Add-ons are switched off, not deleted (past charges name them): { active: false }.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const g = await guard(req, { write: true, admin: true });
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => ({}));
  const r = saveAddon(id, b && typeof b === "object" ? b : {});
  return "error" in r ? json({ error: r.error }, r.status) : json(listAddons(false));
}
