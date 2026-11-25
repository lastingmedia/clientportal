import crypto from "node:crypto";
import { cookies } from "next/headers";
import { db } from "./db";

export const SESSION_COOKIE = "rt_session";
export const SESSION_MS = 14 * 24 * 3600 * 1000;
export const LOGIN_MS = 15 * 60 * 1000;

export const sha = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
export const newToken = () => crypto.randomBytes(32).toString("base64url");

// Admins come from the OWNER_EMAILS environment variable and can never be locked out by the database.
export const adminEmails = () =>
  (process.env.OWNER_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);

// Everyone with full access to all projects: admins plus active team members.
export const ownerEmails = () => [
  ...adminEmails(),
  ...(db.prepare("SELECT email FROM users WHERE role IN ('admin','team') AND active = 1").all() as { email: string }[]).map((r) => r.email),
];

export function normEmail(v: unknown): string {
  if (typeof v !== "string") return "";
  const e = v.trim().toLowerCase();
  return e.length <= 254 && /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(e) ? e : "";
}

// owner = sees and manages everything (admins and team members); admin = can also manage the team
export type User = { email: string; owner: boolean; admin?: boolean; name?: string | null; avatarUrl?: string | null; twoFactor?: boolean };
// the address a profile picture is served from; the version changes whenever the picture does, so browsers refetch it
export const avatarUrl = (id: string, avatar: string | null) => (avatar ? `/api/avatar/${id}?v=${avatar.slice(0, 8)}` : null);

export type Account = { id: string; email: string; name: string | null; role: "admin" | "team" | "client"; password_hash: string | null; active: number; avatar: string | null; totp_enabled: number };
export const accountFor = (email: string) => db.prepare("SELECT id, email, name, role, password_hash, active, avatar, totp_enabled FROM users WHERE email = ?").get(email) as Account | undefined;
// Can this address hold a session / receive a password link? Admins always can; everyone else needs an active account.
export const isActiveAccount = (email: string) => adminEmails().includes(email) || !!accountFor(email)?.active;

export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const row = db.prepare("SELECT email FROM sessions WHERE token_hash = ? AND expires_at > ?").get(sha(token), Date.now()) as { email: string } | undefined;
  if (!row) return null;
  const admin = adminEmails().includes(row.email);
  const acct = accountFor(row.email);
  if (!admin && !acct?.active) return null; // removed or disabled: the session stops working at once
  return { email: row.email, owner: admin || acct!.role !== "client", admin: admin || acct?.role === "admin", name: acct?.name ?? null, avatarUrl: acct ? avatarUrl(acct.id, acct.avatar) : null, twoFactor: !!acct?.totp_enabled };
}

// Reviewer access is derived on every request from live share state, so disabling a share
// or removing a reviewer takes effect immediately even though their session persists.
const SHARE_LIVE = "s.enabled = 1 AND (s.expires_at IS NULL OR s.expires_at > ?)";

export function canAccessAsset(user: User, assetId: string): boolean {
  if (user.owner) return true;
  // a soft-deleted asset ("Recently Deleted") is visible to owners only
  const del = db.prepare("SELECT deleted_at FROM assets WHERE id = ?").get(assetId) as { deleted_at: number | null } | undefined;
  if (del?.deleted_at) return false;
  return !!db
    .prepare(
      `SELECT 1 FROM share_assets sa
       JOIN shares s ON s.id = sa.share_id
       JOIN share_reviewers r ON r.share_id = s.id
       WHERE sa.asset_id = ? AND r.email = ? AND ${SHARE_LIVE} LIMIT 1`
    )
    .get(assetId, user.email, Date.now());
}

export function canAccessShare(user: User, shareId: string): boolean {
  if (user.owner) return !!db.prepare("SELECT 1 FROM shares WHERE id = ?").get(shareId);
  return !!db
    .prepare(`SELECT 1 FROM shares s JOIN share_reviewers r ON r.share_id = s.id WHERE s.id = ? AND r.email = ? AND ${SHARE_LIVE}`)
    .get(shareId, user.email, Date.now());
}

export function assetIdForVersion(versionId: string): string | null {
  const r = db.prepare("SELECT asset_id FROM versions WHERE id = ?").get(versionId) as { asset_id: string } | undefined;
  return r?.asset_id ?? null;
}

// Only same-site relative paths may be used as a post-login destination.
export function safeNext(v: unknown): string {
  return typeof v === "string" && /^\/(?![/\\])/.test(v) && v.length < 500 ? v : "/";
}
