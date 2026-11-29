import { guard, json } from "@/lib/guard";
import { canReports } from "@/lib/reports/access";
import { startReportsAuth } from "@/lib/reports/google";

// Starts the Google sign-in for one client's reports. Returns the address to send the browser to.
export async function POST(req: Request) {
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as { clientId?: unknown };
  const clientId = String(b.clientId ?? "");
  if (!canReports(g.user, clientId)) return json({ error: "forbidden" }, 403);
  const r = startReportsAuth(clientId, g.user.email);
  return "error" in r ? json({ error: r.error }, 400) : json({ url: r.url });
}
