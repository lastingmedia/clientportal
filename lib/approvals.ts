import { db } from "./db";
import { personName } from "./format";
import { avatarUrl } from "./auth";

export function recordStatus(assetId: string, from: string | null, to: string, actor: string) {
  const v = (db.prepare("SELECT MAX(number) AS n FROM versions WHERE asset_id = ?").get(assetId) as { n: number | null }).n;
  db.prepare("INSERT INTO status_history (asset_id, version, from_status, to_status, actor, created_at) VALUES (?,?,?,?,?,?)").run(assetId, v, from, to, actor, Date.now());
}

const who = (email: string) => {
  const u = db.prepare("SELECT id, name, avatar FROM users WHERE email = ?").get(email) as { id: string; name: string | null; avatar: string | null } | undefined;
  return { name: u?.name?.trim() || personName(email), avatarUrl: u ? avatarUrl(u.id, u.avatar) : null };
};

export type Approval = {
  pending: { name: string; by: string; at: number; mine: boolean } | null;
  history: { to: string; from: string | null; version: number | null; actor: string; at: number; system: boolean }[];
};

// What the Fields tab shows: who was asked to approve, and every status change with who made it and when.
// People are shown by name only, never by email address (clients must not learn each other's addresses).
export function approvalFor(assetId: string, viewerEmail: string): Approval {
  const a = db.prepare("SELECT approval_from, approval_by, approval_at FROM assets WHERE id = ?").get(assetId) as { approval_from: string | null; approval_by: string | null; approval_at: number | null } | undefined;
  const rows = db.prepare("SELECT to_status, from_status, version, actor, created_at FROM status_history WHERE asset_id = ? ORDER BY created_at DESC, id DESC LIMIT 30").all(assetId) as
    { to_status: string; from_status: string | null; version: number | null; actor: string; created_at: number }[];
  return {
    pending: a?.approval_from ? { name: who(a.approval_from).name, by: who(a.approval_by ?? "").name, at: a.approval_at ?? 0, mine: a.approval_from === viewerEmail } : null,
    history: rows.map((r) => ({ to: r.to_status, from: r.from_status, version: r.version, actor: r.actor === "system" ? "New version" : who(r.actor).name, at: r.created_at, system: r.actor === "system" })),
  };
}
