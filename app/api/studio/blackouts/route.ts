import { guard, json } from "@/lib/guard";
import { addBlackout, listBlackouts } from "@/lib/studio/setup";

export async function GET(req: Request) {
  const g = await guard(req, { owner: true });
  if ("error" in g) return g.error;
  return json(listBlackouts());
}

export async function POST(req: Request) {
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => ({}));
  const r = addBlackout(b && typeof b === "object" ? b : {});
  return "error" in r ? json({ error: r.error }, r.status) : json(listBlackouts(), 201);
}
