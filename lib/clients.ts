import { featureOn } from "./features";
import { randomUUID } from "node:crypto";
import { db } from "./db";
import { accountFor, adminEmails, avatarUrl, type User } from "./auth";
import { sendMail } from "./mail";
import { log } from "./log";
import { syncScopedShares } from "./shares";
import { ensureClient, issueLink } from "./users";
import { workspaceName } from "./settings";
import { storage } from "./storage";
import { setClientServices } from "./services";

// A client is a company you work for. Its people see every project under it, including ones added later, and the
// team's own work lives under an "internal" client that can never have outside people.
const ACCESS = "Client access";
const nm = (s: unknown) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "");
const okName = (n: string) => n.length >= 1 && n.length <= 120;
const clean = (s: unknown, max: number) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "");

// The services we give a client, shown on their details. Each is a key here and a label for people to read.
export const SHOWCASE = ["Studio Production", "Media Post-Production", "Social Media Development", "YouTube Development", "Creator Representation", "Website Maintenance"] as const;
export const showsOf = (raw: string | null | undefined): string[] => {
  try { const v = JSON.parse(raw ?? "[]"); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; }
};
export const showcaseOf = (raw: string | null | undefined): string[] => {
  try { const v = JSON.parse(raw ?? "[]"); return Array.isArray(v) ? v.filter((x): x is string => (SHOWCASE as readonly string[]).includes(x)) : []; } catch { return []; }
};

// Social media is a service we provide only for clients marked "Social Media Development" under What we provide.
export function providesSocialMedia(clientId: string): boolean {
  const r = db.prepare("SELECT showcase FROM clients WHERE id = ?").get(clientId) as { showcase: string | null } | undefined;
  return showcaseOf(r?.showcase).includes("Social Media Development");
}

export type ClientRow = { id: string; name: string; internal: boolean; archived: boolean; notes: string | null; clientType: string; showcase: string[]; shows: string[]; slackWebhook: string | null; projects: number; people: number; updatedAt: number; logoUrl: string | null };

export function internalClientId(): string {
  const r = db.prepare("SELECT id FROM clients WHERE internal = 1 ORDER BY created_at LIMIT 1").get() as { id: string } | undefined;
  if (r) return r.id;
  const id = randomUUID(), site = workspaceName() === "Workspace" ? "Lasting Media" : workspaceName();
  db.prepare("INSERT INTO clients (id, name, internal, updated_at) VALUES (?, ?, 1, ?)").run(id, `${site} Internal`, Date.now());
  return id;
}

const rowOf = (r: { id: string; name: string; internal: number; archived: number; notes: string | null; client_type?: string | null; updated_at: number; logo: string | null }): ClientRow => ({
  id: r.id, name: r.name, internal: !!r.internal, archived: !!r.archived, notes: r.notes, clientType: r.client_type ?? "", showcase: showcaseOf((r as { showcase?: string | null }).showcase), shows: showsOf((r as { shows?: string | null }).shows), slackWebhook: (r as { slack_webhook?: string | null }).slack_webhook ?? null, logoUrl: r.logo ? `/api/clients/${r.id}/logo?v=${r.logo.slice(0, 8)}` : null,
  updatedAt: Math.max(r.updated_at, (db.prepare("SELECT MAX(updated_at) AS u FROM projects WHERE client_id = ?").get(r.id) as { u: number | null }).u ?? 0),
  projects: (db.prepare("SELECT COUNT(*) AS n FROM projects WHERE client_id = ?").get(r.id) as { n: number }).n,
  people: (db.prepare("SELECT COUNT(*) AS n FROM client_members WHERE client_id = ?").get(r.id) as { n: number }).n,
});

// The team sees every client; a client's person sees only the ones they belong to.
export function listClients(user: User): ClientRow[] {
  const rows = (user.owner
    ? db.prepare("SELECT * FROM clients ORDER BY internal DESC, lower(name)").all()
    : db.prepare("SELECT c.* FROM clients c JOIN client_members m ON m.client_id = c.id WHERE m.email = ? AND c.internal = 0 ORDER BY lower(c.name)").all(user.email)) as Parameters<typeof rowOf>[0][];
  return rows.map((r) => { const out = rowOf(r); return user.owner ? out : { ...out, slackWebhook: null }; });
}
export function getClient(user: User, id: string): ClientRow | null {
  const r = db.prepare("SELECT * FROM clients WHERE id = ?").get(id) as Parameters<typeof rowOf>[0] | undefined;
  if (!r) return null;
  if (!user.owner && !db.prepare("SELECT 1 FROM client_members WHERE client_id = ? AND email = ?").get(id, user.email)) return null;
  const out = rowOf(r);
  return user.owner ? out : { ...out, slackWebhook: null };
}

export function findOrCreateClient(name: string, by: string): string {
  const n = nm(name).slice(0, 120);
  const found = db.prepare("SELECT id FROM clients WHERE lower(name) = lower(?)").get(n) as { id: string } | undefined;
  if (found) return found.id;
  return createClient(n, by) as string;
}

export function createClient(name: unknown, by: string, notes?: unknown, clientType?: unknown): string | { error: string; status: number } {
  const n = nm(name);
  if (!okName(n)) return { error: "Give the client a name (up to 120 characters)", status: 400 };
  if (db.prepare("SELECT 1 FROM clients WHERE lower(name) = lower(?)").get(n)) return { error: "A client with that name already exists", status: 409 };
  const id = randomUUID();
  db.prepare("INSERT INTO clients (id, name, notes, client_type, created_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run(id, n, clean(notes, 2000) || null, clean(clientType, 40), by, Date.now());
  setClientServices(id, ["booking"]); // new clients start with Studio booking; other modules are switched on from the client page when they are back
  return id;
}

export function updateClient(id: string, patch: { name?: unknown; notes?: unknown; clientType?: unknown; archived?: unknown; services?: unknown; showcase?: unknown; slackWebhook?: unknown; shows?: unknown }): { ok: true } | { error: string; status: number } {
  const c = db.prepare("SELECT internal FROM clients WHERE id = ?").get(id) as { internal: number } | undefined;
  if (!c) return { error: "not found", status: 404 };
  if (patch.services !== undefined) {
    if (c.internal) return { error: "The internal client is team-only; services don't apply", status: 400 };
    if (!Array.isArray(patch.services)) return { error: "services must be a list", status: 400 };
    setClientServices(id, patch.services);
    syncScopedShares(); // switching Review on or off grants or withdraws the client's access to its files
  }
  if (patch.clientType !== undefined) db.prepare("UPDATE clients SET client_type = ? WHERE id = ?").run(clean(patch.clientType, 40), id);
  if (patch.shows !== undefined) {
    const seen = new Set<string>(), list: string[] = [];
    for (const x of Array.isArray(patch.shows) ? patch.shows : []) {
      if (typeof x !== "string") continue;
      const t = x.trim().slice(0, 120);
      if (t && !seen.has(t.toLowerCase())) { seen.add(t.toLowerCase()); list.push(t); }
    }
    db.prepare("UPDATE clients SET shows = ? WHERE id = ?").run(JSON.stringify(list.slice(0, 100)), id);
  }
  if (patch.showcase !== undefined) {
    const keep = (Array.isArray(patch.showcase) ? patch.showcase : []).filter((x): x is string => typeof x === "string" && (SHOWCASE as readonly string[]).includes(x));
    db.prepare("UPDATE clients SET showcase = ? WHERE id = ?").run(JSON.stringify([...new Set(keep)]), id);
  }
  if (patch.name !== undefined) {
    const n = nm(patch.name);
    if (!okName(n)) return { error: "Give the client a name (up to 120 characters)", status: 400 };
    if (db.prepare("SELECT 1 FROM clients WHERE lower(name) = lower(?) AND id != ?").get(n, id)) return { error: "A client with that name already exists", status: 409 };
    db.prepare("UPDATE clients SET name = ? WHERE id = ?").run(n, id);
    db.prepare("UPDATE projects SET client = ? WHERE client_id = ?").run(n, id);
  }
  if (patch.notes !== undefined) db.prepare("UPDATE clients SET notes = ? WHERE id = ?").run(clean(patch.notes, 2000) || null, id);
  if (patch.slackWebhook !== undefined) db.prepare("UPDATE clients SET slack_webhook = ? WHERE id = ?").run(clean(patch.slackWebhook, 500) || null, id);
  if (typeof patch.archived === "boolean") {
    if (c.internal && patch.archived) return { error: "The internal client can't be archived", status: 400 };
    db.prepare("UPDATE clients SET archived = ? WHERE id = ?").run(patch.archived ? 1 : 0, id);
  }
  db.prepare("UPDATE clients SET updated_at = ? WHERE id = ?").run(Date.now(), id);
  return { ok: true };
}

export function deleteClient(id: string): { ok: true } | { error: string; status: number } {
  const c = db.prepare("SELECT internal FROM clients WHERE id = ?").get(id) as { internal: number } | undefined;
  if (!c) return { error: "not found", status: 404 };
  if (c.internal) return { error: "The internal client can't be deleted", status: 400 };
  const n = (db.prepare("SELECT COUNT(*) AS n FROM projects WHERE client_id = ?").get(id) as { n: number }).n;
  if (n > 0) return { error: `This client still has ${n} project${n === 1 ? "" : "s"}. Delete ${n === 1 ? "it" : "them"} (or move ${n === 1 ? "it" : "them"} to another client) first, then delete the client.`, status: 409 };
  const sid = db.prepare("SELECT id FROM shares WHERE scope_type = 'client' AND scope_id = ?").get(id) as { id: string } | undefined;
  if (sid) db.prepare("DELETE FROM shares WHERE id = ?").run(sid.id);
  const logo = (db.prepare("SELECT logo FROM clients WHERE id = ?").get(id) as { logo: string | null }).logo;
  db.prepare("DELETE FROM clients WHERE id = ?").run(id);
  if (logo) void storage.remove(logo).catch(() => {});
  return { ok: true };
}

// Putting a project under a client shares it with that client's people (and takes it away from the old client's).
export function setProjectClient(projectId: string, clientId: string): { ok: true } | { error: string; status: number } {
  const c = db.prepare("SELECT name FROM clients WHERE id = ?").get(clientId) as { name: string } | undefined;
  if (!c) return { error: "client not found", status: 404 };
  db.prepare("UPDATE projects SET client_id = ?, client = ?, updated_at = ? WHERE id = ?").run(clientId, c.name, Date.now(), projectId);
  syncScopedShares();
  return { ok: true };
}

// ---- the client's people --------------------------------------------------------------------------------------
function accessShare(clientId: string, by: string): string {
  const s = db.prepare("SELECT id FROM shares WHERE scope_type = 'client' AND scope_id = ?").get(clientId) as { id: string } | undefined;
  if (s) return s.id;
  const id = randomUUID();
  db.prepare("INSERT INTO shares (id, name, created_by, scope_type, scope_id) VALUES (?, ?, ?, 'client', ?)").run(id, ACCESS, by, clientId);
  syncScopedShares();
  return id;
}

export type ClientPerson = { email: string; name: string | null; status: "active" | "invited" | "disabled"; avatarUrl: string | null };
export function clientMembers(clientId: string): ClientPerson[] {
  return (db.prepare("SELECT email FROM client_members WHERE client_id = ? ORDER BY email").all(clientId) as { email: string }[]).map(({ email }) => {
    const a = accountFor(email);
    return { email, name: a?.name ?? null, status: !a?.active ? "disabled" : a.password_hash ? "active" : "invited", avatarUrl: a ? avatarUrl(a.id, a.avatar) : null } as ClientPerson;
  });
}

// `onboarding`: a new client's first contact. The invitation is the welcome to set up their portal (and walks them through onboarding).
export async function addClientMembers(base: string | null, clientId: string, emails: string[], by: string, byName: string, opts: { onboarding?: boolean } = {}): Promise<{ added: string[]; skipped: string[] }> {
  const c = db.prepare("SELECT name, internal FROM clients WHERE id = ?").get(clientId) as { name: string; internal: number };
  if (c.internal) return { added: [], skipped: emails };
  const sid = accessShare(clientId, by);
  const added: string[] = [], skipped: string[] = [];
  for (const e of emails) {
    const a = accountFor(e);
    if (adminEmails().includes(e) || (a && a.role !== "client")) { skipped.push(e); continue; } // the team already sees everything
    ensureClient(e, by);
    const r = db.prepare("INSERT OR IGNORE INTO client_members (client_id, email, added_at) VALUES (?, ?, ?)").run(clientId, e, Date.now());
    db.prepare("INSERT OR IGNORE INTO share_reviewers (share_id, email) VALUES (?, ?)").run(sid, e);
    if (r.changes) added.push(e);
  }
  if (base) {
    await Promise.all(added.map(async (to) => {
      const acct = accountFor(to);
      const setup = acct && !acct.password_hash ? issueLink(base, to, "invite") : null;
      const welcome = opts.onboarding;
      const text = welcome
        ? `Welcome to Lasting Media!\n\nWe've set up your portal for ${c.name}.\n\nFirst, set your password (the link works once and expires in 7 days): [Click Here](${setup ?? `${base}/`})${featureOn("onboarding") ? "\n\nThen you'll be guided through a few short steps: your details, your brand, and who gives final approval. It takes about ten minutes, and you can save as you go." : ""}`
        : setup
          ? `${byName} gave you access to ${c.name}'s projects.\n\nFirst, set your password (the link works once and expires in 7 days):\n\n${setup}\n\nThen open your projects: ${base}/`
          : `${byName} gave you access to ${c.name}'s projects.\n\nOpen them: ${base}/\n\nSign in with this email address (${to}) and your password.`;
      const subject = welcome ? `Set up your ${c.name} portal at Lasting Media` : `${byName} gave you access to ${c.name}`;
      await sendMail(to, subject, text, welcome ? {} : { cta: setup ? { label: "Set your password", url: setup } : { label: "Open your projects", url: `${base}/` } }).catch((e) => log.error("client mail failed", e));
    }));
  }
  return { added, skipped };
}

// Send a contact the portal introduction and a fresh set-password link. Only for a contact of this client who has not set a password yet.
export async function sendPortalInvite(base: string, clientId: string, email: string, byName: string): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const c = db.prepare("SELECT name, internal FROM clients WHERE id = ?").get(clientId) as { name: string; internal: number } | undefined;
  if (!c || c.internal) return { ok: false, error: "not found", status: 404 };
  const member = db.prepare("SELECT 1 FROM client_members WHERE client_id = ? AND email = ?").get(clientId, email);
  if (!member) return { ok: false, error: "That person isn't a contact of this client.", status: 404 };
  const acct = accountFor(email);
  if (!acct) return { ok: false, error: "No portal account for this contact yet.", status: 409 };
  if (acct.password_hash) return { ok: false, error: "They have already set up their account. Ask them to sign in, or send a password reset.", status: 409 };
  const setup = issueLink(base, email, "invite");
  const text = `${byName} has set up a Lasting Media portal for ${c.name}.\n\nIn the portal you can see your projects and files, your studio bookings and reports, and talk to the team in one place. Set up your own account to get started (the link works once and expires in 7 days):\n\n${setup}\n\nAfter that, sign in at ${base}/login with this email address.`;
  await sendMail(email, `Set up your ${c.name} portal at Lasting Media`, text, { cta: { label: "Set up your account", url: setup } }).catch((e) => log.error("portal invite mail failed", e));
  return { ok: true };
}

export function removeClientMember(clientId: string, email: string) {
  db.prepare("DELETE FROM client_members WHERE client_id = ? AND email = ?").run(clientId, email);
  const s = db.prepare("SELECT id FROM shares WHERE scope_type = 'client' AND scope_id = ?").get(clientId) as { id: string } | undefined;
  if (s) db.prepare("DELETE FROM share_reviewers WHERE share_id = ? AND email = ?").run(s.id, email);
}

// People who belong to a client, for the Team & clients page.
export const clientsOfPerson = (email: string): { id: string; name: string }[] =>
  db.prepare("SELECT c.id, c.name FROM clients c JOIN client_members m ON m.client_id = c.id WHERE m.email = ? ORDER BY lower(c.name)").all(email) as { id: string; name: string }[];

