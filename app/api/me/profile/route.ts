import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { accountFor, adminEmails } from "@/lib/auth";
import { guard, json } from "@/lib/guard";

// Your own display name (it is what other people see in comments and when they tag you).
export async function PATCH(req: Request) {
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => ({}));
  const name = typeof b.name === "string" ? b.name.replace(/[@\n\r]/g, "").replace(/\s+/g, " ").trim().slice(0, 60) : "";
  let acct = accountFor(g.user.email);
  if (!acct) {
    if (!adminEmails().includes(g.user.email)) return json({ error: "forbidden" }, 403);
    db.prepare("INSERT INTO users (id, email, role) VALUES (?, ?, 'admin')").run(randomUUID(), g.user.email);
    acct = accountFor(g.user.email)!;
  }
  db.prepare("UPDATE users SET name = ? WHERE id = ?").run(name || null, acct.id);
  return json({ name: name || null });
}
