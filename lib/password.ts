import crypto from "node:crypto";

export const MIN_PASSWORD = 10;
export const MAX_PASSWORD = 200;

// scrypt with a per-password random salt; stored as "scrypt$<salt>$<hash>" (both base64url).
export function hashPassword(pw: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64);
  return `scrypt$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

export function verifyPassword(pw: string, stored: string | null): boolean {
  // a missing account or password still costs one hash, so response time doesn't reveal which emails exist
  const parts = (stored ?? "").split("$");
  const ok = parts.length === 3 && parts[0] === "scrypt";
  const salt = Buffer.from(ok ? parts[1] : "AAAAAAAAAAAAAAAAAAAAAA", "base64url");
  const want = ok ? Buffer.from(parts[2], "base64url") : Buffer.alloc(64);
  const got = crypto.scryptSync(pw, salt, 64);
  return crypto.timingSafeEqual(got, want) && ok;
}

export function passwordProblem(pw: unknown): string | null {
  if (typeof pw !== "string") return "Enter a password";
  if (pw.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters`;
  if (pw.length > MAX_PASSWORD) return "That password is too long";
  return null;
}
