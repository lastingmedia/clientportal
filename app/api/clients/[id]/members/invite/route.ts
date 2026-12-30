import { normEmail } from "@/lib/auth";
import { appBase, guard, json } from "@/lib/guard";
import { displayName } from "@/lib/names";
import { sendPortalInvite } from "@/lib/clients";

// The team sends a client contact the portal introduction and a set-password link (only while they have not set a password yet).
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const email = normEmail((await req.json().catch(() => ({}))).email);
  if (!email) return json({ error: "Who should get the invitation?" }, 400);
  const base = appBase(req);
  if (!base) return json({ error: "The portal's address isn't set up, so the invitation can't be sent." }, 500);
  const r = await sendPortalInvite(base, id, email, displayName(g.user.email));
  if (!r.ok) return json({ error: r.error }, r.status);
  return json({ ok: true });
}
