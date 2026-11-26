import { guard, json } from "@/lib/guard";
import { createEngineer, listEngineers } from "@/lib/studio/setup";

export async function GET(req: Request) {
  const g = await guard(req, { admin: true });
  if ("error" in g) return g.error;
  return json(listEngineers());
}

export async function POST(req: Request) {
  const g = await guard(req, { write: true, admin: true });
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => ({}));
  const r = createEngineer(b && typeof b === "object" ? b : {});
  return "error" in r ? json({ error: r.error }, r.status) : json(listEngineers(), 201);
}
