import { randomUUID } from "node:crypto";
import { db } from "./db";
import { adminEmails, accountFor, avatarUrl, newToken, sha, type Account } from "./auth";
import { sendMail } from "./mail";
import { log } from "./log";

export const RESET_MS = 60 * 60_000;           // "forgot password" links
export const INVITE_MS = 7 * 24 * 3600_000;    // invitations

export type Role = "admin" | "team" | "client";

export function createAccount(email: string, role: Role, by: string, name?: string | null): Account {
  db.prepare("INSERT INTO users (id, email, name, role, created_by) VALUES (?, ?, ?, ?, ?)").run(randomUUID(), email, name?.trim().slice(0, 120) || null, role, by);
  return accountFor(email)!;
}

// Marketing consent is opt-in only and always recorded with when and where it was given ("booking", "onboarding", "profile", ...).
// Turning it off keeps the timestamp so there is a record of the change.
export function setMarketingConsent(email: string, optIn: boolean, source: string) {
  db.prepare("UPDATE users SET marketing_opt_in = ?, marketing_opt_in_at = ?, marketing_source = ? WHERE email = ?").run(optIn ? 1 : 0, Date.now(), source.slice(0, 40), email);
}

// Active accounts that have opted in to marketing email.
export const marketingContacts = (): { email: string; name: string | null; optedInAt: number | null; source: string | null }[] =>
  (db.prepare("SELECT email, name, marketing_opt_in_at AS optedInAt, marketing_source AS source FROM users WHERE marketing_opt_in = 1 AND active = 1 ORDER BY email").all()) as { email: string; name: string | null; optedInAt: number | null; source: string | null }[];

// Someone typed an address into a share: they become a client account unless they already have one.
export function ensureClient(email: string, by: string): Account {
  return accountFor(email) ?? (adminEmails().includes(email) ? ({ email, role: "admin" } as Account) : createAccount(email, "client", by));
}

// One link per email at a time; it signs the holder in once they choose a password.
export function issueLink(base: string, email: string, purpose: "invite" | "reset"): string {
  const token = newToken();
  db.prepare("DELETE FROM login_tokens WHERE email = ? OR expires_at < ?").run(email, Date.now());
  db.prepare("INSERT INTO login_tokens (token_hash, email, expires_at, purpose) VALUES (?, ?, ?, ?)").run(sha(token), email, Date.now() + (purpose === "invite" ? INVITE_MS : RESET_MS), purpose);
  return `${base}/auth/verify?token=${token}`;
}

export async function sendLink(base: string, email: string, purpose: "invite" | "reset", by?: string): Promise<string> {
  const link = issueLink(base, email, purpose);
  const hours = purpose === "invite" ? "7 days" : "1 hour";
  try {
    await sendMail(email,
      purpose === "invite" ? "You've been invited — set your password" : "Reset your password",
      purpose === "invite"
        ? `${by ? `${by} invited you` : "You've been invited"} to the review portal.\n\nSet your password to sign in (the link works once and expires in ${hours}):\n\n${link}\n\nAfter that, sign in at ${base}/login with this email address.`
        : `Use this link to choose a new password. It works once and expires in ${hours}:\n\n${link}\n\nIf you didn't ask for this, ignore this email; your password hasn't changed.`,
      { cta: { label: purpose === "invite" ? "Set your password" : "Choose a new password", url: link } });
  } catch (e) {
    log.error("password mail failed", e);
  }
  return link;
}

export function removeAccount(id: string) {
  const u = db.prepare("SELECT email FROM users WHERE id = ?").get(id) as { email: string } | undefined;
  if (!u) return;
  db.transaction(() => {
    db.prepare("DELETE FROM sessions WHERE email = ?").run(u.email);
    db.prepare("DELETE FROM login_tokens WHERE email = ?").run(u.email);
    db.prepare("DELETE FROM share_reviewers WHERE email = ?").run(u.email);
    db.prepare("DELETE FROM notification_prefs WHERE email = ?").run(u.email);
    db.prepare("DELETE FROM users WHERE id = ?").run(id);
  })();
}

export type Person = { id: string; email: string; name: string | null; role: Role; status: "active" | "invited" | "disabled"; lastLogin: number | null; env: boolean; assets: number; createdAt: string; avatarUrl: string | null; twoFactor: boolean; clients: { id: string; name: string }[] };

export function listPeople(): Person[] {
  const rows = db.prepare("SELECT id, email, name, role, password_hash, active, last_login, created_at, avatar, totp_enabled FROM users ORDER BY role = 'client', lower(coalesce(name, email))").all() as
    { id: string; email: string; name: string | null; role: Role; password_hash: string | null; active: number; last_login: number | null; created_at: string; avatar: string | null; totp_enabled: number }[];
  const admins = adminEmails();
  const live = "s.enabled = 1 AND (s.expires_at IS NULL OR s.expires_at > ?)";
  const out: Person[] = rows.map((r) => ({
    id: r.id, email: r.email, name: r.name, role: admins.includes(r.email) ? "admin" : r.role,
    status: !r.active ? "disabled" : r.password_hash ? "active" : "invited", lastLogin: r.last_login, env: admins.includes(r.email), createdAt: r.created_at, avatarUrl: avatarUrl(r.id, r.avatar), twoFactor: !!r.totp_enabled,
    clients: db.prepare("SELECT c.id, c.name FROM client_members m JOIN clients c ON c.id = m.client_id WHERE m.email = ? ORDER BY lower(c.name)").all(r.email) as { id: string; name: string }[],
    assets: r.role === "client"
      ? (db.prepare(`SELECT COUNT(DISTINCT sa.asset_id) AS n FROM share_assets sa JOIN shares s ON s.id = sa.share_id JOIN share_reviewers rv ON rv.share_id = s.id JOIN assets a ON a.id = sa.asset_id
                     WHERE rv.email = ? AND a.deleted_at IS NULL AND ${live}`).get(r.email, Date.now()) as { n: number }).n
      : 0,
  }));
  // admins named in the environment always exist, even before they have ever signed in
  for (const e of admins) if (!out.some((p) => p.email === e)) out.unshift({ id: `env:${e}`, email: e, name: null, role: "admin", status: "invited", lastLogin: null, env: true, assets: 0, createdAt: "", avatarUrl: null, twoFactor: false, clients: [] });
  return out.sort((a, b) => (a.role === "client" ? 1 : 0) - (b.role === "client" ? 1 : 0));
}
