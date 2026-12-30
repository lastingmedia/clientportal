import { db } from "@/lib/db";
import { appBase, guard, json } from "@/lib/guard";
import { channelOf, createClientChannel } from "@/lib/slack-app";

const exists = (id: string) => !!db.prepare("SELECT 1 FROM clients WHERE id = ? AND internal = 0").get(id);

// Whether the client has a Slack channel yet, and its name.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { owner: true });
  if ("error" in g) return g.error;
  if (!exists(id)) return json({ error: "not found" }, 404);
  return json(channelOf(id));
}

// The team creates the client's private Slack channel.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const r = await createClientChannel(id);
  if (!r.ok) return json({ error: r.error }, r.status);
  return json(channelOf(id));
}
