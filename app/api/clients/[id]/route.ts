import { guard, json } from "@/lib/guard";
import { clientMembers, deleteClient, getClient, updateClient } from "@/lib/clients";
import { checkUrl } from "@/lib/integrations";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req);
  if ("error" in g) return g.error;
  const c = getClient(g.user, id);
  if (!c) return json({ error: "not found" }, 404);
  return json({ ...c, members: g.user.owner ? clientMembers(id) : undefined });
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  if (body.slackWebhook) {
    const checked = await checkUrl(String(body.slackWebhook), "slack");
    if (!checked.ok) return json({ error: checked.error }, 400);
    body.slackWebhook = checked.url.toString();
  }
  const r = updateClient(id, body);
  return "error" in r ? json({ error: r.error }, r.status) : json({ ok: true });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const r = deleteClient(id);
  return "error" in r ? json({ error: r.error }, r.status) : json({ ok: true });
}
