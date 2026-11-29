import { guard, json } from "@/lib/guard";
import { canReports } from "@/lib/reports/access";
import { disconnect } from "@/lib/reports/google";

// Removes a client's Google connection and its saved choices. The tokens are deleted, not just hidden.
export async function POST(req: Request) {
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as { clientId?: unknown };
  const clientId = String(b.clientId ?? "");
  if (!canReports(g.user, clientId)) return json({ error: "forbidden" }, 403);
  disconnect(clientId);
  return json({ ok: true });
}
