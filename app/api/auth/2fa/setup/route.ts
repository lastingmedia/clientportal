import { db } from "@/lib/db";
import { accountFor, adminEmails } from "@/lib/auth";
import { guard, json } from "@/lib/guard";
import { limited } from "@/lib/ratelimit";
import { workspaceName } from "@/lib/settings";
import { newSecret, otpauth, qrDataUrl, seal, twoFactorOf } from "@/lib/totp";
import { randomUUID } from "node:crypto";

// Step one of turning on two-factor: make a secret and show it as a QR code. Nothing is active until a code is confirmed.
export async function POST(req: Request) {
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  if (limited(`2fa:setup:${g.user.email}`, 10, 3600_000)) return json({ error: "Too many attempts. Try again later." }, 429);
  if (twoFactorOf(g.user.email)?.totp_enabled) return json({ error: "Two-factor sign-in is already on" }, 409);
  if (!accountFor(g.user.email)) {
    if (!adminEmails().includes(g.user.email)) return json({ error: "forbidden" }, 403);
    db.prepare("INSERT INTO users (id, email, role) VALUES (?, ?, 'admin')").run(randomUUID(), g.user.email);
  }
  const secret = newSecret();
  db.prepare("UPDATE users SET totp_secret = ?, totp_enabled = 0, totp_last = NULL WHERE email = ?").run(seal(secret), g.user.email);
  const issuer = workspaceName() === "Workspace" ? "Lasting Media" : workspaceName();
  const uri = otpauth(g.user.email, secret, issuer);
  return json({ secret: secret.match(/.{1,4}/g)!.join(" "), uri, qr: await qrDataUrl(uri) });
}
