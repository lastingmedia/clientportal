import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { accountFor, adminEmails } from "@/lib/auth";
import { guard, json } from "@/lib/guard";

// Your own display name (it is what other people see in comments and when they tag you).
export async function PATCH(req: Request) {
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => ({}));
  const hasName = typeof b.name === "string", hasPhone = typeof b.phone === "string";
  if (!hasName && !hasPhone) return json({ error: "Nothing to save" }, 400);
  const name = hasName ? b.name.replace(/[@\n\r]/g, "").replace(/\s+/g, " ").trim().slice(0, 60) : "";
  const phone = hasPhone ? b.phone.replace(/[^\d+()\-.\s]/g, "").replace(/\s+/g, " ").trim().slice(0, 30) : "";
  if (hasPhone && b.phone.trim() && phone.replace(/\D/g, "").length < 7) return json({ error: "Enter a phone number with at least 7 digits" }, 400);
  let acct = accountFor(g.user.email);
  if (!acct) {
    if (!adminEmails().includes(g.user.email)) return json({ error: "forbidden" }, 403);
    db.prepare("INSERT INTO users (id, email, role) VALUES (?, ?, 'admin')").run(randomUUID(), g.user.email);
    acct = accountFor(g.user.email)!;
  }
  if (hasName) db.prepare("UPDATE users SET name = ? WHERE id = ?").run(name || null, acct.id);
  if (hasPhone) db.prepare("UPDATE users SET phone = ? WHERE id = ?").run(phone || null, acct.id);
  return json({ name: hasName ? name || null : undefined, phone: hasPhone ? phone || null : undefined });
}
