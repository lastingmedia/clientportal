import { guard, json } from "@/lib/guard";
import { addClientMembers, createClient, listClients, updateClient } from "@/lib/clients";
import { db } from "@/lib/db";
import { baseUrl } from "@/lib/notify";
import { personName } from "@/lib/format";
import { setClientServices } from "@/lib/services";

export async function GET(req: Request) {
  const g = await guard(req);
  if ("error" in g) return g.error;
  return json(listClients(g.user));
}

// The team adds a client: its name, type, services, and the first contact (name and email). The contact is invited to set up their
// portal account, and is walked through onboarding when they sign in.
export async function POST(req: Request) {
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const contactEmail = typeof b.contactEmail === "string" ? b.contactEmail.trim().toLowerCase() : "";
  const contactName = typeof b.contactName === "string" ? b.contactName.replace(/[\r\n]/g, " ").trim().slice(0, 80) : "";
  if (!contactName) return json({ error: "Enter the contact's name." }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) return json({ error: "Enter the contact's email address." }, 400);
  const r = createClient(b.name, g.user.email, b.notes, b.clientType);
  if (typeof r !== "string") return json({ error: r.error }, r.status);
  const id = r;
  updateClient(id, { showcase: b.showcase });
  if (Array.isArray(b.services)) setClientServices(id, b.services);
  const byName = personName(g.user.email);
  const base = baseUrl();
  const inv = await addClientMembers(base, id, [contactEmail], g.user.email, byName, { onboarding: true });
  // their name on the account, so the team and the client see it
  db.prepare("UPDATE users SET name = ? WHERE email = ? AND (name IS NULL OR name = '')").run(contactName, contactEmail);
  return json({ id, invited: inv.added.includes(contactEmail), skipped: inv.skipped }, 201);
}
