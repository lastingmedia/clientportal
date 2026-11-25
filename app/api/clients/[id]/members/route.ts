import { db } from "@/lib/db";
import { normEmail } from "@/lib/auth";
import { appBase, guard, json } from "@/lib/guard";
import { displayName } from "@/lib/names";
import { parseEmails } from "@/lib/shares";
import { addClientMembers, clientMembers, removeClientMember } from "@/lib/clients";

const exists = (id: string) => !!db.prepare("SELECT 1 FROM clients WHERE id = ?").get(id);

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { owner: true });
  if ("error" in g) return g.error;
  if (!exists(id)) return json({ error: "not found" }, 404);
  return json(clientMembers(id));
}

// Add people by email: they get an account and an invitation, and see all of this client's projects.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const c = db.prepare("SELECT internal FROM clients WHERE id = ?").get(id) as { internal: number } | undefined;
  if (!c) return json({ error: "not found" }, 404);
  if (c.internal) return json({ error: "The internal client is for the team's own work and can't have outside people" }, 400);
  const b = await req.json().catch(() => ({}));
  const emails = parseEmails(b.emails);
  if (!emails.length) return json({ error: "Enter at least one email address" }, 400);
  const r = await addClientMembers(appBase(req), id, emails, g.user.email, displayName(g.user.email));
  const nm = typeof b.name === "string" ? b.name.trim().slice(0, 120) : "";
  if (nm && emails.length === 1) db.prepare("UPDATE users SET name = ? WHERE email = ? AND name IS NULL AND role = 'client'").run(nm, emails[0]);
  return json({ ...r, members: clientMembers(id) });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  if (!exists(id)) return json({ error: "not found" }, 404);
  const email = normEmail((await req.json().catch(() => ({}))).email);
  if (!email) return json({ error: "email required" }, 400);
  removeClientMember(id, email);
  return json(clientMembers(id));
}
