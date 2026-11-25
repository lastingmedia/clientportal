import { db } from "@/lib/db";
import { accountFor, isActiveAccount, newToken, normEmail, sha } from "@/lib/auth";
import { verifyPassword } from "@/lib/password";
import { startSession } from "@/lib/session";
import { twoFactorOf } from "@/lib/totp";
import { clientIp, json, sameOrigin } from "@/lib/guard";
import { limited } from "@/lib/ratelimit";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "forbidden" }, 403);
  const body = await req.json().catch(() => ({}));
  const email = normEmail(body.email);
  const password = typeof body.password === "string" ? body.password.slice(0, 300) : "";
  if (!email || !password) return json({ error: "Enter your email and password" }, 400);

  const ip = clientIp(req);
  if (limited(`pw:email:${email}`, 10, 15 * 60_000) || (ip && limited(`pw:ip:${ip}`, 40, 15 * 60_000))) {
    return json({ error: "Too many attempts. Try again in a few minutes." }, 429);
  }
  const acct = accountFor(email);
  const good = verifyPassword(password, acct?.password_hash ?? null) && isActiveAccount(email);
  if (!good) return json({ error: "Incorrect email or password" }, 401); // same answer for every failure

  // second factor: the password was right, but the session only starts after the authenticator code
  if (twoFactorOf(email)?.totp_enabled) {
    const challenge = newToken();
    db.prepare("DELETE FROM login_tokens WHERE email = ? AND purpose = 'mfa'").run(email);
    db.prepare("INSERT INTO login_tokens (token_hash, email, expires_at, purpose) VALUES (?, ?, ?, 'mfa')").run(sha(challenge), email, Date.now() + 5 * 60_000);
    return json({ mfa: true, challenge });
  }
  return startSession(email);
}
