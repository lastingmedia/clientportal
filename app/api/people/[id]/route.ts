import { db } from "@/lib/db";
import { adminEmails } from "@/lib/auth";
import { guard, json } from "@/lib/guard";
import { removeAccount } from "@/lib/users";

type Row = { id: string; email: string; role: "admin" | "team" | "client" };
const load = (id: string) => db.prepare("SELECT id, email, role FROM users WHERE id = ?").get(id) as Row | undefined;
// changing a team member or admin takes an admin; clients can be managed by any owner
const allowed = (user: { admin?: boolean }, r: Row) => r.role === "client" || !!user.admin;

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const r = load(id);
  if (!r) return json({ error: "not found" }, 404);
  if (!allowed(g.user, r)) return json({ error: "Only an admin can change team members" }, 403);
  const b = await req.json().catch(() => ({}));
  if (b.name !== undefined) db.prepare("UPDATE users SET name = ? WHERE id = ?").run(typeof b.name === "string" && b.name.trim() ? b.name.trim().slice(0, 120) : null, id);
  if (typeof b.active === "boolean") {
    if (adminEmails().includes(r.email) || r.email === g.user.email) return json({ error: "You can't turn off this account" }, 400);
    db.prepare("UPDATE users SET active = ? WHERE id = ?").run(b.active ? 1 : 0, id);
    if (!b.active) db.prepare("DELETE FROM sessions WHERE email = ?").run(r.email);
  }
  return json({ ok: true });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const r = load(id);
  if (!r) return json({ error: "not found" }, 404);
  if (!allowed(g.user, r)) return json({ error: "Only an admin can remove team members" }, 403);
  if (adminEmails().includes(r.email) || r.email === g.user.email) return json({ error: "You can't remove this account" }, 400);
  removeAccount(id);
  return json({ ok: true });
}
