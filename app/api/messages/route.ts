import { guard, json } from "@/lib/guard";
import { limited } from "@/lib/ratelimit";
import { clientsOfPerson } from "@/lib/clients";
import { chatFor, conversation, searchMessages, sendToTeam } from "@/lib/messages";
import { officeOpen } from "@/lib/office-hours";

export const dynamic = "force-dynamic";

// The conversation with a client. The client's people see their own client's; the team sees any client's.
export async function GET(req: Request) {
  const g = await guard(req);
  if ("error" in g) return g.error;
  const clientId = new URL(req.url).searchParams.get("clientId") ?? "";
  if (g.user.owner) return json({ open: officeOpen(), messages: conversation(clientId, "team") });
  if (!clientsOfPerson(g.user.email).some((c) => c.id === clientId)) return json({ error: "forbidden" }, 403);
  const q = new URL(req.url).searchParams.get("q");
  if (q !== null) return json({ results: searchMessages(clientId, q) });
  return json(chatFor(clientId, g.user.email, new URL(req.url).searchParams.get("conversation") ?? undefined));
}

// A client writes to the team.
export async function POST(req: Request) {
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  if (limited(`message:${g.user.email}`, 30, 3600_000)) return json({ error: "You've sent a lot of messages. Please try again later." }, 429);
  const b = (await req.json().catch(() => ({}))) as { clientId?: unknown; body?: unknown; conversationId?: unknown };
  const r = await sendToTeam(g.user, String(b.clientId ?? ""), String(b.body ?? ""), typeof b.conversationId === "string" ? b.conversationId : null);
  return "error" in r ? json({ error: r.error }, r.status) : json({ ok: true, message: r.message, open: officeOpen() });
}
