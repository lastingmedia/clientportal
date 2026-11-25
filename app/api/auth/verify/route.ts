import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { SESSION_COOKIE, accountFor, adminEmails, isActiveAccount, newToken, sha } from "@/lib/auth";
import { hashPassword, passwordProblem } from "@/lib/password";
import { sessionMs } from "@/lib/settings";
import { clientIp, json, sameOrigin } from "@/lib/guard";
import { limited } from "@/lib/ratelimit";
import { acceptSecondFactor, twoFactorOf } from "@/lib/totp";

// Accepting an invitation or a reset link: the link plus a new password signs you in. It is a POST so
// link prefetchers/email scanners (which only GET) can't burn it.
export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "forbidden" }, 403);
  const ip = clientIp(req);
  if (ip && limited(`verify:ip:${ip}`, 30, 15 * 60_000)) return json({ error: "Too many attempts" }, 429);

  const body2 = await req.json().catch(() => ({})) as { token?: unknown; password?: unknown; code?: unknown };
  const { token, password } = body2;
  if (typeof token !== "string" || token.length > 200) return json({ error: "Link invalid or expired" }, 400);
  const problem = passwordProblem(password);
  if (problem) return json({ error: problem }, 400);

  const hash = sha(token);
  const now = Date.now();
  // a password reset must not become a way around two-factor: the link plus the code, or nothing
  const pending = db.prepare("SELECT email FROM login_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?").get(hash, now) as { email: string } | undefined;
  if (pending && twoFactorOf(pending.email)?.totp_enabled) {
    const code = typeof body2.code === "string" ? body2.code : "";
    if (!code) return json({ error: "Enter the code from your authenticator app", needs2fa: true }, 401);
    if (limited(`mfa:reset:${pending.email}`, 8, 15 * 60_000)) return json({ error: "Too many attempts. Try again in a few minutes." }, 429);
    if (!acceptSecondFactor(pending.email, code)) return json({ error: "That code isn't right", needs2fa: true }, 401);
  }
  // single atomic claim: only one request can flip used_at from NULL
  const claimed = db.prepare("UPDATE login_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?").run(now, hash, now);
  if (!claimed.changes) return json({ error: "Link invalid or expired" }, 400);
  const { email } = db.prepare("SELECT email FROM login_tokens WHERE token_hash = ?").get(hash) as { email: string };
  if (!isActiveAccount(email)) return json({ error: "Link invalid or expired" }, 400);

  if (!accountFor(email) && adminEmails().includes(email)) db.prepare("INSERT INTO users (id, email, role) VALUES (?, ?, 'admin')").run(crypto.randomUUID(), email);
  db.prepare("UPDATE users SET password_hash = ?, last_login = ? WHERE email = ?").run(hashPassword(String(password)), now, email);
  db.prepare("DELETE FROM sessions WHERE email = ?").run(email); // a changed password signs out every other device

  const session = newToken();
  db.prepare("INSERT INTO sessions (token_hash, email, expires_at) VALUES (?, ?, ?)").run(sha(session), email, now + sessionMs());
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, session, { httpOnly: true, sameSite: "lax", secure: (process.env.APP_URL ?? "").startsWith("https"), path: "/", maxAge: sessionMs() / 1000 });
  return res;
}
