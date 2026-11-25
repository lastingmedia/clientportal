import { displayName } from "@/lib/names";
import { accountFor, adminEmails, normEmail } from "@/lib/auth";
import { appBase, guard, json } from "@/lib/guard";
import { createAccount, listPeople, sendLink } from "@/lib/users";

export async function GET(req: Request) {
  const g = await guard(req, { owner: true });
  if ("error" in g) return g.error;
  return json(listPeople());
}

// Team members and admins can add clients; only admins can add team members.
export async function POST(req: Request) {
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => ({}));
  const role = b.role === "team" ? "team" : b.role === "client" ? "client" : null;
  const email = normEmail(b.email);
  if (!role) return json({ error: "role must be team or client" }, 400);
  if (!email) return json({ error: "Enter a valid email address" }, 400);
  if (role === "team" && !g.user.admin) return json({ error: "Only an admin can add team members" }, 403);
  if (accountFor(email) || adminEmails().includes(email)) return json({ error: "That email already has an account" }, 409);
  const name = typeof b.name === "string" ? b.name : null;
  const acct = createAccount(email, role, g.user.email, name);
  const base = appBase(req);
  // the link is also returned, so it can be copied and sent by hand if email isn't working
  const link = base ? await sendLink(base, email, "invite", displayName(g.user.email)) : null;
  return json({ id: acct.id, link }, 201);
}
