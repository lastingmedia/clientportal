import { db } from "./db";
import { accountFor, normEmail } from "./auth";
import { issueLink } from "./users";
import { sendMail } from "./mail";
import { log } from "./log";
import { recordEvent } from "./notify";
import { clientHasService } from "./services";

export const MAX_REVIEWERS = 50;

export function parseEmails(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.map(normEmail).filter(Boolean))].slice(0, MAX_REVIEWERS);
}

// A share can be pinned to a folder (with its subfolders) or a whole project. Its asset list is kept in
// share_assets, so every access check keeps working unchanged; this recomputes that list whenever files
// are added, moved or removed. Cheap at this scale, so it simply recomputes every scoped share.
export function syncScopedShares(opts: { actor?: string } = {}) {
  const shares = db.prepare("SELECT id, scope_type, scope_id FROM shares WHERE scope_type IS NOT NULL").all() as { id: string; scope_type: "folder" | "project" | "client"; scope_id: string }[];
  if (!shares.length) return;
  const added: { shareId: string; assetId: string }[] = [];
  const tx = db.transaction(() => {
    for (const sh of shares) {
      // a client's people only get its files while the Review service is on for that client
      const want = (sh.scope_type === "client"
        ? (clientHasService(sh.scope_id, "review") ? db.prepare("SELECT a.id FROM assets a JOIN projects p ON p.id = a.project_id WHERE p.client_id = ?").all(sh.scope_id) : [])
        : sh.scope_type === "project"
        ? db.prepare("SELECT id FROM assets WHERE project_id = ?").all(sh.scope_id)
        : db.prepare(`WITH RECURSIVE t(id) AS (SELECT ? UNION ALL SELECT f.id FROM folders f JOIN t ON f.parent_id = t.id)
                      SELECT id FROM assets WHERE folder_id IN (SELECT id FROM t)`).all(sh.scope_id)) as { id: string }[];
      const have = new Set((db.prepare("SELECT asset_id FROM share_assets WHERE share_id = ?").all(sh.id) as { asset_id: string }[]).map((r) => r.asset_id));
      const wantSet = new Set(want.map((r) => r.id));
      for (const a of have) if (!wantSet.has(a)) db.prepare("DELETE FROM share_assets WHERE share_id = ? AND asset_id = ?").run(sh.id, a);
      for (const a of wantSet) if (!have.has(a)) { db.prepare("INSERT INTO share_assets (share_id, asset_id) VALUES (?, ?)").run(sh.id, a); added.push({ shareId: sh.id, assetId: a }); }
    }
  });
  tx();
  // Files that just appeared in something already shared: tell the people it is shared with. (Creating a share, or
  // adding someone to a project, passes no actor: everything in it is "new" to them then, and they get an invitation instead.)
  if (opts.actor) {
    for (const { shareId, assetId } of added) {
      const live = db.prepare("SELECT 1 FROM shares WHERE id = ? AND enabled = 1 AND (expires_at IS NULL OR expires_at > ?)").get(shareId, Date.now());
      if (!live || !db.prepare("SELECT 1 FROM assets WHERE id = ? AND deleted_at IS NULL").get(assetId)) continue;
      const to = (db.prepare("SELECT email FROM share_reviewers WHERE share_id = ?").all(shareId) as { email: string }[]).map((r) => r.email);
      try { recordEvent({ assetId, type: "asset_added", actor: opts.actor, to }); } catch (e) { log.error("notification failed", e); }
    }
  }
}

export function shareView(id: string) {
  const s = db.prepare("SELECT id, name, enabled, expires_at, allow_download, watermark, created_by, created_at, scope_type, scope_id FROM shares WHERE id = ?").get(id) as
    | { id: string; name: string; enabled: number; expires_at: number | null; allow_download: number; watermark: number; created_by: string; created_at: string; scope_type: string | null; scope_id: string | null }
    | undefined;
  if (!s) return null;
  return {
    ...s,
    scopeName: s.scope_type === "folder" ? (db.prepare("SELECT name FROM folders WHERE id = ?").get(s.scope_id) as { name: string } | undefined)?.name ?? null
      : s.scope_type === "project" ? (db.prepare("SELECT name FROM projects WHERE id = ?").get(s.scope_id) as { name: string } | undefined)?.name ?? null : null,
    enabled: !!s.enabled, allowDownload: !!s.allow_download, watermark: !!s.watermark,
    reviewers: (db.prepare("SELECT email FROM share_reviewers WHERE share_id = ? ORDER BY email").all(id) as { email: string }[]).map((r) => r.email),
    assets: db.prepare("SELECT a.id, a.name FROM share_assets sa JOIN assets a ON a.id = sa.asset_id WHERE sa.share_id = ?").all(id) as { id: string; name: string }[],
  };
}

// Reviewers need an account. Someone new gets an invitation to set a password; someone who already has
// one just gets the link to the share.
export async function invite(base: string, shareId: string, shareName: string, owner: string, emails: string[]) {
  const link = `${base}/share/${shareId}`;
  await Promise.all(
    emails.map((to) => {
      const acct = accountFor(to);
      const needsPassword = !!acct && !acct.password_hash;
      const first = needsPassword ? issueLink(base, to, "invite") : null;
      const body = first
        ? `${owner} invited you to review "${shareName}".\n\nFirst, set your password (the link works once and expires in 7 days):\n\n${first}\n\nThen open: ${link}`
        : `${owner} invited you to review "${shareName}".\n\nOpen: ${link}\n\nSign in with this email address (${to}) and your password.`;
      return sendMail(to, `${owner} shared "${shareName}" with you`, body, { cta: first ? { label: "Set your password", url: first } : { label: "Open the review", url: link } }).catch((e) => log.error("invite mail failed", e));
    })
  );
}
