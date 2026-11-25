import { db } from "@/lib/db";
import { accountFor } from "@/lib/auth";
import { guard, json } from "@/lib/guard";
import { limited } from "@/lib/ratelimit";
import { verifyPassword } from "@/lib/password";
import { acceptSecondFactor, twoFactorOf } from "@/lib/totp";

// Turning it off takes your password and a current code: a borrowed, signed-in browser can't switch it off.
export async function POST(req: Request) {
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  if (limited(`2fa:disable:${g.user.email}`, 8, 15 * 60_000)) return json({ error: "Too many attempts. Try again later." }, 429);
  if (!twoFactorOf(g.user.email)?.totp_enabled) return json({ ok: true });
  const b = await req.json().catch(() => ({}));
  const acct = accountFor(g.user.email);
  if (acct?.password_hash && !verifyPassword(typeof b.password === "string" ? b.password : "", acct.password_hash)) return json({ error: "Your password isn't right" }, 400);
  if (!acceptSecondFactor(g.user.email, typeof b.code === "string" ? b.code : "")) return json({ error: "That code isn't right" }, 400);
  db.prepare("UPDATE users SET totp_enabled = 0, totp_secret = NULL, totp_last = NULL, backup_codes = NULL WHERE email = ?").run(g.user.email);
  return json({ ok: true });
}
