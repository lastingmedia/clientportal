import { randomUUID } from "node:crypto";
import { db } from "./db";
import { accountFor, adminEmails } from "./auth";
import { sendMail } from "./mail";
import { log } from "./log";
import { syncScopedShares } from "./shares";
import { ensureClient, issueLink } from "./users";

const LIVE = "s.enabled = 1 AND (s.expires_at IS NULL OR s.expires_at > ?)";
const ACCESS_NAME = "Project access";

// Everyone you add to a project is a reviewer on one project-wide share, so they see all of it, including
// files and folders added later. Separate share links (a folder, a few assets) keep working beside it.
export function accessShareId(projectId: string, by: string, create = true): string | null {
  const s = db.prepare("SELECT id FROM shares WHERE scope_type = 'project' AND scope_id = ? AND name = ?").get(projectId, ACCESS_NAME) as { id: string } | undefined;
  if (s) return s.id;
  if (!create) return null;
  const id = randomUUID();
  db.prepare("INSERT INTO shares (id, name, created_by, scope_type, scope_id) VALUES (?, ?, ?, 'project', ?)").run(id, ACCESS_NAME, by, projectId);
  syncScopedShares();
  return id;
}

export type Member = { email: string; name: string | null; status: "active" | "invited" | "disabled"; direct: boolean; via: string[] };

export function projectMembers(projectId: string): Member[] {
  const now = Date.now();
  const rows = db.prepare(
    `SELECT DISTINCT r.email, s.name AS share, (s.scope_type = 'project' AND s.scope_id = ? AND s.name = ?) AS direct
     FROM share_reviewers r JOIN shares s ON s.id = r.share_id
     WHERE ${LIVE} AND (
       s.id IN (SELECT sa.share_id FROM share_assets sa JOIN assets a ON a.id = sa.asset_id WHERE a.project_id = ? AND a.deleted_at IS NULL)
       OR (s.scope_type = 'project' AND s.scope_id = ?)
       OR (s.scope_type = 'folder' AND s.scope_id IN (SELECT id FROM folders WHERE project_id = ?)))
     ORDER BY r.email`).all(projectId, ACCESS_NAME, now, projectId, projectId, projectId) as { email: string; share: string; direct: number }[];
  const by = new Map<string, Member>();
  for (const r of rows) {
    const m = by.get(r.email) ?? (() => {
      const a = accountFor(r.email);
      return { email: r.email, name: a?.name ?? null, status: !a?.active ? "disabled" : a.password_hash ? "active" : "invited", direct: false, via: [] } as Member;
    })();
    if (r.direct) m.direct = true; else m.via.push(r.share);
    by.set(r.email, m);
  }
  return [...by.values()];
}

export async function addMembers(base: string | null, projectId: string, projectName: string, emails: string[], by: string, byName: string) {
  const sid = accessShareId(projectId, by)!;
  const added: string[] = [];
  for (const e of emails) {
    if (adminEmails().includes(e) || (accountFor(e) && accountFor(e)!.role !== "client")) continue; // the team already sees everything
    ensureClient(e, by);
    const r = db.prepare("INSERT OR IGNORE INTO share_reviewers (share_id, email) VALUES (?, ?)").run(sid, e);
    if (r.changes) added.push(e);
  }
  if (base) {
    await Promise.all(added.map(async (to) => {
      const acct = accountFor(to);
      const setup = acct && !acct.password_hash ? issueLink(base, to, "invite") : null;
      const text = setup
        ? `${byName} added you to "${projectName}".\n\nFirst, set your password (the link works once and expires in 7 days):\n\n${setup}\n\nThen open the project: ${base}/project/${projectId}`
        : `${byName} added you to "${projectName}".\n\nOpen it: ${base}/project/${projectId}\n\nSign in with this email address (${to}) and your password.`;
      await sendMail(to, `${byName} added you to "${projectName}"`, text, { cta: setup ? { label: "Set your password", url: setup } : { label: "Open the project", url: `${base}/project/${projectId}` } }).catch((e) => log.error("member mail failed", e));
    }));
  }
  return added;
}

export function removeMember(projectId: string, email: string) {
  const sid = accessShareId(projectId, "", false);
  if (sid) db.prepare("DELETE FROM share_reviewers WHERE share_id = ? AND email = ?").run(sid, email);
}
