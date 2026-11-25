import { displayName } from "@/lib/names";
import { db } from "@/lib/db";
import { appBase, guard, json } from "@/lib/guard";
import { parseEmails } from "@/lib/shares";
import { normEmail } from "@/lib/auth";
import { addMembers, projectMembers, removeMember } from "@/lib/members";

const exists = (id: string) => db.prepare("SELECT name FROM projects WHERE id = ?").get(id) as { name: string } | undefined;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { owner: true });
  if ("error" in g) return g.error;
  if (!exists(id)) return json({ error: "not found" }, 404);
  return json(projectMembers(id));
}

// Add people (by email; people without an account get one and an invitation).
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const p = exists(id);
  if (!p) return json({ error: "not found" }, 404);
  const b = await req.json().catch(() => ({}));
  const emails = parseEmails(b.emails);
  if (!emails.length) return json({ error: "Enter at least one email address" }, 400);
  await addMembers(appBase(req), id, p.name, emails, g.user.email, displayName(g.user.email));
  return json(projectMembers(id));
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  if (!exists(id)) return json({ error: "not found" }, 404);
  const b = await req.json().catch(() => ({}));
  const email = normEmail(b.email);
  if (!email) return json({ error: "email required" }, 400);
  removeMember(id, email);
  return json(projectMembers(id));
}
