import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { SESSION_COOKIE, accountFor, adminEmails, sha } from "@/lib/auth";
import { guard, json } from "@/lib/guard";
import { limited } from "@/lib/ratelimit";
import { hashPassword, passwordProblem, verifyPassword } from "@/lib/password";

// Change your own password. If you have none yet (e.g. an admin from the environment), no current one is needed.
export async function POST(req: Request) {
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  if (limited(`pwchange:${g.user.email}`, 10, 15 * 60_000)) return json({ error: "Too many attempts. Try again later." }, 429);
  const b = await req.json().catch(() => ({}));
  const problem = passwordProblem(b.password);
  if (problem) return json({ error: problem }, 400);
  const acct = accountFor(g.user.email);
  if (acct?.password_hash && !verifyPassword(typeof b.current === "string" ? b.current : "", acct.password_hash)) return json({ error: "Your current password is not right" }, 400);
  if (!acct && !adminEmails().includes(g.user.email)) return json({ error: "forbidden" }, 403);
  if (!acct) db.prepare("INSERT INTO users (id, email, role) VALUES (?, ?, 'admin')").run(crypto.randomUUID(), g.user.email);
  db.prepare("UPDATE users SET password_hash = ? WHERE email = ?").run(hashPassword(b.password), g.user.email);
  // keep this device signed in, sign out the others
  const mine = (await cookies()).get(SESSION_COOKIE)?.value;
  db.prepare("DELETE FROM sessions WHERE email = ? AND token_hash != ?").run(g.user.email, mine ? sha(mine) : "");
  return json({ ok: true });
}
