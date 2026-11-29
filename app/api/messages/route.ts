import { guard, json } from "@/lib/guard";
import { limited } from "@/lib/ratelimit";
import { sendToTeam } from "@/lib/messages";

// A client writes to the team from their home page.
export async function POST(req: Request) {
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  if (limited(`message:${g.user.email}`, 20, 3600_000)) return json({ error: "You've sent a lot of messages. Please try again later." }, 429);
  const b = (await req.json().catch(() => ({}))) as { clientId?: unknown; body?: unknown };
  const r = await sendToTeam(g.user, String(b.clientId ?? ""), String(b.body ?? ""));
  return "error" in r ? json({ error: r.error }, r.status) : json({ ok: true });
}
