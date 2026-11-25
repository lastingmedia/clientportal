import { displayName } from "@/lib/names";
import { db } from "@/lib/db";
import { appBase, guard, json } from "@/lib/guard";
import { sendLink } from "@/lib/users";

// (Re)send an invitation or password-reset link, and hand back the link itself.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const r = db.prepare("SELECT email, role, password_hash, active FROM users WHERE id = ?").get(id) as { email: string; role: string; password_hash: string | null; active: number } | undefined;
  if (!r) return json({ error: "not found" }, 404);
  if (r.role !== "client" && !g.user.admin) return json({ error: "Only an admin can do this for team members" }, 403);
  if (!r.active) return json({ error: "Turn the account back on first" }, 400);
  const base = appBase(req);
  if (!base) return json({ error: "APP_URL is not set" }, 500);
  const link = await sendLink(base, r.email, r.password_hash ? "reset" : "invite", displayName(g.user.email));
  return json({ link, emailed: true });
}
