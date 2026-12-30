import { guard, json } from "@/lib/guard";
import { limited } from "@/lib/ratelimit";
import { createConversation } from "@/lib/messages";

export const dynamic = "force-dynamic";

// A client starts a named conversation inside their chat with the team.
export async function POST(req: Request) {
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  if (limited(`conversation:${g.user.email}`, 30, 3600_000)) return json({ error: "Please try again later." }, 429);
  const b = (await req.json().catch(() => ({}))) as { clientId?: unknown; title?: unknown };
  const r = createConversation(g.user, String(b.clientId ?? ""), String(b.title ?? ""));
  return "error" in r ? json({ error: r.error }, r.status) : json({ ok: true, conversation: r.conversation });
}
