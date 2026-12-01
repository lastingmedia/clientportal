import { guard, json } from "@/lib/guard";
import { postTeamReply } from "@/lib/messages";

// The team answers a client in the portal. Team only.
export async function POST(req: Request) {
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as { clientId?: unknown; body?: unknown };
  const r = await postTeamReply(g.user, String(b.clientId ?? ""), String(b.body ?? ""));
  return "error" in r ? json({ error: r.error }, r.status) : json({ ok: true, message: r.message });
}
