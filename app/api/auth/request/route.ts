import { isActiveAccount, accountFor, normEmail } from "@/lib/auth";
import { appBase, clientIp, json, sameOrigin } from "@/lib/guard";
import { limited } from "@/lib/ratelimit";
import { sendLink } from "@/lib/users";
import { log } from "@/lib/log";

// "Forgot password" (also how a first-time admin sets a password). Always answers { ok: true } so the
// response never reveals whether an address has an account.
export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "forbidden" }, 403);
  const body = await req.json().catch(() => ({}));
  const email = normEmail(body.email);
  if (!email) return json({ error: "Enter a valid email address" }, 400);

  const ip = clientIp(req);
  if (limited(`login:email:${email}`, 5, 15 * 60_000) || (ip && limited(`login:ip:${ip}`, 20, 15 * 60_000))) {
    return json({ error: "Too many requests. Try again later." }, 429);
  }
  if (isActiveAccount(email)) {
    const base = appBase(req);
    if (!base) { log.error("APP_URL must be set in production to send password links"); return json({ ok: true }); }
    await sendLink(base, email, accountFor(email)?.password_hash ? "reset" : "invite");
  }
  return json({ ok: true });
}
