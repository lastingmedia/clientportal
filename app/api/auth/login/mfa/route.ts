import { db } from "@/lib/db";
import { isActiveAccount, sha } from "@/lib/auth";
import { clientIp, json, sameOrigin } from "@/lib/guard";
import { limited } from "@/lib/ratelimit";
import { startSession } from "@/lib/session";
import { acceptSecondFactor } from "@/lib/totp";

// Step two of signing in: the code from the authenticator app (or a backup code), with the challenge from step one.
export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "forbidden" }, 403);
  const b = await req.json().catch(() => ({}));
  const challenge = typeof b.challenge === "string" ? b.challenge.slice(0, 200) : "";
  const code = typeof b.code === "string" ? b.code.slice(0, 40) : "";
  if (!challenge || !code) return json({ error: "Enter your code" }, 400);
  const h = sha(challenge);
  const row = db.prepare("SELECT email FROM login_tokens WHERE token_hash = ? AND purpose = 'mfa' AND used_at IS NULL AND expires_at > ?").get(h, Date.now()) as { email: string } | undefined;
  if (!row) return json({ error: "That sign-in has expired. Start again." }, 400);
  const ip = clientIp(req);
  if (limited(`mfa:c:${h}`, 6, 5 * 60_000) || limited(`mfa:e:${row.email}`, 12, 15 * 60_000) || (ip && limited(`mfa:ip:${ip}`, 40, 15 * 60_000))) return json({ error: "Too many attempts. Try again in a few minutes." }, 429);
  if (!isActiveAccount(row.email) || !acceptSecondFactor(row.email, code)) return json({ error: "That code isn't right" }, 401);
  db.prepare("UPDATE login_tokens SET used_at = ? WHERE token_hash = ?").run(Date.now(), h); // one challenge, one sign-in
  return startSession(row.email);
}
