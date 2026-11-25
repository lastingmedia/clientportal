import { db } from "@/lib/db";
import { guard, json } from "@/lib/guard";
import { limited } from "@/lib/ratelimit";
import { checkCode, newBackupCodes, open, twoFactorOf } from "@/lib/totp";

// Step two: prove the app is set up by typing a code from it. Returns the backup codes, once.
export async function POST(req: Request) {
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  if (limited(`2fa:enable:${g.user.email}`, 10, 15 * 60_000)) return json({ error: "Too many attempts. Try again later." }, 429);
  const u = twoFactorOf(g.user.email);
  if (!u?.totp_secret || u.totp_enabled) return json({ error: "Start the setup again" }, 400);
  const b = await req.json().catch(() => ({}));
  const secret = open(u.totp_secret);
  const step = secret && typeof b.code === "string" ? checkCode(secret, b.code, null) : null;
  if (step == null) return json({ error: "That code isn't right. Check the time on your phone and try the next code." }, 400);
  const codes = newBackupCodes();
  db.prepare("UPDATE users SET totp_enabled = 1, totp_last = ?, backup_codes = ? WHERE email = ?").run(step, JSON.stringify(codes.hashed), g.user.email);
  return json({ ok: true, backupCodes: codes.plain });
}
