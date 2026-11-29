import { db } from "./db";
import type { User } from "./auth";
import { visible } from "./projects";
import { personName } from "./format";

// Data for a client's home page: what needs them, what changed since they last looked, and their clients.
export type HomeLink = { text: string; href: string };

// Files they have been asked to approve and that aren't approved yet, newest first.
export function awaitingMyApproval(user: User, clientId: string | null, limit = 20) {
  const v = visible(user);
  return db.prepare(`SELECT a.id, a.name, p.name AS project FROM assets a JOIN projects p ON p.id = a.project_id
    WHERE a.approval_from = ? AND a.status != 'approved' AND ${v.sql} ${clientId ? "AND p.client_id = ?" : ""}
    ORDER BY a.updated_at DESC LIMIT ?`).all(user.email, ...v.args, ...(clientId ? [clientId] : []), limit) as { id: string; name: string; project: string }[];
}

export const homeSeenAt = (email: string): number | null =>
  (db.prepare("SELECT home_seen_at AS t FROM users WHERE email = ?").get(email) as { t: number | null } | undefined)?.t ?? null;
export const markHomeSeen = (email: string) => db.prepare("UPDATE users SET home_seen_at = ? WHERE email = ?").run(Date.now(), email);

const WHAT: Record<string, string> = { comment: "commented on", reply: "replied on", status: "updated the status of", resolved: "resolved a comment on", reopened: "reopened a comment on", version: "uploaded a new version of" };

// What happened on their files since `since`: the total, and the newest few as sentences with a link to the file.
export function changesSince(user: User, since: number, clientId: string | null, limit = 6): { total: number; items: HomeLink[] } {
  const v = visible(user);
  const where = `n.recipient = ? AND n.created_at > ? AND n.asset_id IS NOT NULL AND ${v.sql} ${clientId ? "AND p.client_id = ?" : ""}`;
  const from = `FROM notifications n JOIN assets a ON a.id = n.asset_id JOIN projects p ON p.id = a.project_id WHERE ${where}`;
  const args = [user.email, since, ...v.args, ...(clientId ? [clientId] : [])];
  const total = (db.prepare(`SELECT COUNT(*) AS c ${from}`).get(...args) as { c: number }).c;
  const rows = db.prepare(`SELECT n.type, n.actor, a.id AS assetId, a.name AS assetName ${from} ORDER BY n.created_at DESC LIMIT ?`).all(...args, limit) as { type: string; actor: string; assetId: string; assetName: string }[];
  return { total, items: rows.map((r) => ({ text: `${personName(r.actor)} ${WHAT[r.type] ?? "updated"} ${r.assetName}`, href: `/asset/${r.assetId}` })) };
}

// The file they opened most recently, to pick up where they left off.
export function lastOpened(user: User): { id: string; name: string; project: string } | null {
  const v = visible(user);
  return (db.prepare(`SELECT a.id, a.name, p.name AS project FROM asset_seen s JOIN assets a ON a.id = s.asset_id JOIN projects p ON p.id = a.project_id
    WHERE s.email = ? AND ${v.sql} ORDER BY s.seen_at DESC LIMIT 1`).get(user.email, ...v.args) as { id: string; name: string; project: string } | undefined) ?? null;
}

// The clients this person belongs to, with their logos, for the client switcher.
export function myClients(email: string): { id: string; name: string; logoUrl: string | null }[] {
  const rows = db.prepare("SELECT c.id, c.name, c.logo FROM clients c JOIN client_members m ON m.client_id = c.id WHERE m.email = ? AND c.internal = 0 AND c.archived = 0 ORDER BY lower(c.name)").all(email) as { id: string; name: string; logo: string | null }[];
  return rows.map((r) => ({ id: r.id, name: r.name, logoUrl: r.logo ? `/api/clients/${r.id}/logo?v=${r.logo.slice(0, 8)}` : null }));
}
