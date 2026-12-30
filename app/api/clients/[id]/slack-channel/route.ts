import { db } from "@/lib/db";
import { appBase, guard, json } from "@/lib/guard";
import { channelOf, createClientChannel, linkClientChannel, listSlackChannels } from "@/lib/slack-app";

const exists = (id: string) => !!db.prepare("SELECT 1 FROM clients WHERE id = ? AND internal = 0").get(id);

// Whether the client has a Slack channel yet, and its name.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { owner: true });
  if ("error" in g) return g.error;
  if (!exists(id)) return json({ error: "not found" }, 404);
  // ?options=1 lists the channels the app can see, for linking one that already exists
  if (new URL(req.url).searchParams.get("options")) {
    const r = await listSlackChannels();
    return r.ok ? json(r) : json({ error: r.error }, r.status);
  }
  return json(channelOf(id));
}

// The team links an existing channel (with a channelId), or creates the client's private Slack channel.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as { channelId?: unknown };
  const r = typeof b.channelId === "string" && b.channelId.trim()
    ? await linkClientChannel(id, b.channelId.trim())
    : await createClientChannel(id);
  if (!r.ok) return json({ error: r.error }, r.status);
  return json(channelOf(id));
}
