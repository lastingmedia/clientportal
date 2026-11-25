import { db } from "./db";
import { avatarUrl, type User } from "./auth";
import { personName } from "./format";

export type Candidate = { id: string; label: string; avatarUrl?: string | null };

type Row = { id: string; email: string; name: string | null; role: string; avatar?: string | null };
const label = (r: { email: string; name: string | null }) => (r.name?.trim() || personName(r.email)).replace(/[@\n]/g, "");

// Who can this person tag on this asset? Team members can tag anyone who can open it. Clients can tag
// the team only, so one client never learns who else is a client.
export function mentionCandidates(user: User, assetId: string, internal = false): (Candidate & { email: string })[] {
  const team = db.prepare("SELECT id, email, name, role, avatar FROM users WHERE role IN ('admin','team') AND active = 1").all() as Row[];
  const out = team.map((r) => ({ id: r.id, email: r.email, label: label(r), avatarUrl: avatarUrl(r.id, r.avatar ?? null) }));
  if (user.owner && !internal) {
    const clients = db.prepare(
      `SELECT DISTINCT u.id, u.email, u.name, u.role, u.avatar FROM users u
       JOIN share_reviewers r ON r.email = u.email JOIN shares s ON s.id = r.share_id JOIN share_assets sa ON sa.share_id = s.id
       WHERE u.role = 'client' AND u.active = 1 AND sa.asset_id = ? AND s.enabled = 1 AND (s.expires_at IS NULL OR s.expires_at > ?)`).all(assetId, Date.now()) as Row[];
    out.push(...clients.map((r) => ({ id: r.id, email: r.email, label: label(r), avatarUrl: avatarUrl(r.id, r.avatar ?? null) })));
  }
  return out.filter((c) => c.email !== user.email).sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));
}

// Keep only tags that are allowed and still appear in the text as "@Label".
export function resolveMentions(user: User, assetId: string, picked: unknown, text: string, internal = false): { email: string; label: string }[] {
  if (!Array.isArray(picked)) return [];
  const ok = new Map(mentionCandidates(user, assetId, internal).map((c) => [c.id, c]));
  const out = new Map<string, { email: string; label: string }>();
  for (const p of picked.slice(0, 20)) {
    const c = ok.get(typeof p?.id === "string" ? p.id : "");
    if (c && text.includes(`@${c.label}`)) out.set(c.email, { email: c.email, label: c.label });
  }
  return [...out.values()];
}

export function mentionsFor(commentIds: string[]): Record<string, { label: string }[]> {
  const out: Record<string, { label: string }[]> = {};
  if (!commentIds.length) return out;
  const rows = db.prepare(`SELECT comment_id, label FROM comment_mentions WHERE comment_id IN (${commentIds.map(() => "?").join(",")})`).all(...commentIds) as { comment_id: string; label: string }[];
  for (const r of rows) (out[r.comment_id] ??= []).push({ label: r.label });
  return out;
}
