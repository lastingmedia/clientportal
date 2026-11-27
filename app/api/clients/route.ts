import { guard, json } from "@/lib/guard";
import { createClient, listClients } from "@/lib/clients";

export async function GET(req: Request) {
  const g = await guard(req);
  if ("error" in g) return g.error;
  return json(listClients(g.user));
}

export async function POST(req: Request) {
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => ({}));
  const r = createClient(b.name, g.user.email, b.notes, b.clientType);
  return typeof r === "string" ? json({ id: r }, 201) : json({ error: r.error }, r.status);
}
