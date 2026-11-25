import { db } from "@/lib/db";
import { guard, json } from "@/lib/guard";

// Someone lost their phone and their backup codes: reset their two-factor and sign them out everywhere.
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const r = db.prepare("SELECT email, role FROM users WHERE id = ?").get(id) as { email: string; role: string } | undefined;
  if (!r) return json({ error: "not found" }, 404);
  if (r.role !== "client" && !g.user.admin) return json({ error: "Only an admin can reset a team member" }, 403);
  db.prepare("UPDATE users SET totp_enabled = 0, totp_secret = NULL, totp_last = NULL, backup_codes = NULL WHERE id = ?").run(id);
  db.prepare("DELETE FROM sessions WHERE email = ?").run(r.email);
  return json({ ok: true });
}
