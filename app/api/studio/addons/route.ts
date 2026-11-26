import { guard, json } from "@/lib/guard";
import { listAddons, saveAddon } from "@/lib/studio/closeout";

export async function GET(req: Request) {
  const g = await guard(req, { admin: true });
  if ("error" in g) return g.error;
  return json(listAddons(false));
}

export async function POST(req: Request) {
  const g = await guard(req, { write: true, admin: true });
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => ({}));
  const r = saveAddon(0, b && typeof b === "object" ? b : {});
  return "error" in r ? json({ error: r.error }, r.status) : json(listAddons(false), 201);
}
