import crypto from "node:crypto";
import QRCode from "qrcode";
import { db } from "./db";
import { sha } from "./auth";

// ---- RFC 6238 time-based one-time passwords (what Google Authenticator, 1Password, Authy etc. generate) ----
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const b32encode = (b: Buffer) => { let bits = 0, v = 0, out = ""; for (const x of b) { v = (v << 8) | x; bits += 8; while (bits >= 5) { out += B32[(v >>> (bits - 5)) & 31]; bits -= 5; } } if (bits) out += B32[(v << (5 - bits)) & 31]; return out; };
export const b32decode = (s: string) => { let bits = 0, v = 0; const out: number[] = []; for (const c of s.replace(/[\s=-]/g, "").toUpperCase()) { const i = B32.indexOf(c); if (i < 0) continue; v = (v << 5) | i; bits += 5; if (bits >= 8) { out.push((v >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(out); };

export const newSecret = () => b32encode(crypto.randomBytes(20));
const STEP = 30;
export const stepNow = (now = Date.now()) => Math.floor(now / 1000 / STEP);
export function code(secret: string, step: number): string {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac("sha1", b32decode(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String(((h[o] & 0x7f) << 24 | h[o + 1] << 16 | h[o + 2] << 8 | h[o + 3]) % 1_000_000).padStart(6, "0");
}
// the accepted step (within one step either side, to allow for clock drift), or null; a step already used is refused
export function checkCode(secret: string, input: string, lastUsed: number | null, now = Date.now()): number | null {
  const given = input.replace(/\s/g, "");
  if (!/^\d{6}$/.test(given)) return null;
  const cur = stepNow(now);
  for (const st of [cur, cur - 1, cur + 1]) {
    if (lastUsed != null && st <= lastUsed) continue;
    const want = Buffer.from(code(secret, st)), got = Buffer.from(given);
    if (crypto.timingSafeEqual(want, got)) return st;
  }
  return null;
}
export const otpauth = (email: string, secret: string, issuer: string) =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(email)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP}`;
export const qrDataUrl = (uri: string) => QRCode.toDataURL(uri, { margin: 1, width: 220, errorCorrectionLevel: "M" });

// ---- the secret is stored encrypted (AES-256-GCM) under a key that lives apart from the users table ----
function key(): Buffer {
  const row = db.prepare("SELECT value FROM secrets WHERE name = 'totp'").get() as { value: string } | undefined;
  if (row) return Buffer.from(row.value, "hex");
  db.prepare("INSERT OR IGNORE INTO secrets (name, value) VALUES ('totp', ?)").run(crypto.randomBytes(32).toString("hex"));
  return Buffer.from((db.prepare("SELECT value FROM secrets WHERE name = 'totp'").get() as { value: string }).value, "hex");
}
export function seal(plain: string): string {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64url")).join(".");
}
export function open(sealed: string): string | null {
  try {
    const [iv, tag, enc] = sealed.split(".").map((p) => Buffer.from(p, "base64url"));
    const d = crypto.createDecipheriv("aes-256-gcm", key(), iv); d.setAuthTag(tag);
    return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
  } catch { return null; }
}

// ---- backup codes: eight single-use codes for a lost phone, kept only as hashes ----
export function newBackupCodes(): { plain: string[]; hashed: string[] } {
  const plain = Array.from({ length: 8 }, () => { const h = crypto.randomBytes(5).toString("hex"); return `${h.slice(0, 5)}-${h.slice(5)}`; });
  return { plain, hashed: plain.map((c) => sha(c)) };
}
export const normBackup = (s: string) => s.trim().toLowerCase().replace(/\s/g, "");

type Row = { email: string; totp_secret: string | null; totp_enabled: number; totp_last: number | null; backup_codes: string | null };
export const twoFactorOf = (email: string) => db.prepare("SELECT email, totp_secret, totp_enabled, totp_last, backup_codes FROM users WHERE email = ?").get(email) as Row | undefined;

// A sign-in code (6 digits) or a backup code; consumed on success.
export function acceptSecondFactor(email: string, input: string): boolean {
  const u = twoFactorOf(email);
  if (!u?.totp_enabled || !u.totp_secret) return false;
  const secret = open(u.totp_secret);
  if (!secret) return false;
  const step = checkCode(secret, input, u.totp_last);
  if (step != null) { db.prepare("UPDATE users SET totp_last = ? WHERE email = ? AND (totp_last IS NULL OR totp_last < ?)").run(step, email, step); return true; }
  const hashes: string[] = JSON.parse(u.backup_codes ?? "[]");
  const h = sha(normBackup(input));
  if (hashes.includes(h)) { db.prepare("UPDATE users SET backup_codes = ? WHERE email = ?").run(JSON.stringify(hashes.filter((x) => x !== h)), email); return true; }
  return false;
}
