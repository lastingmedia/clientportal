import { db } from "@/lib/db";
import { canAccessAsset } from "@/lib/auth";
import { guard, json } from "@/lib/guard";
import { mentionCandidates } from "@/lib/mentions";
import { recordEvent } from "@/lib/notify";
import { touchAsset } from "@/lib/projects";
import { log } from "@/lib/log";
import { approvalFor } from "@/lib/approvals";

// The team can ask one named person (a team member, or a client who can open the asset) to approve it.
// { userId } picks them from the same list as @-tags.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  if (!canAccessAsset(g.user, id)) return json({ error: "not found" }, 404);
  const b = await req.json().catch(() => ({}));
  const who = mentionCandidates({ ...g.user, owner: true }, id).find((c) => c.id === b.userId);
  if (!who) return json({ error: "Choose someone who can see this asset" }, 400);
  db.prepare("UPDATE assets SET approval_from = ?, approval_by = ?, approval_at = ? WHERE id = ?").run(who.email, g.user.email, Date.now(), id);
  touchAsset(id);
  try { recordEvent({ assetId: id, type: "approval_request", actor: g.user.email, to: who.email }); } catch (e) { log.error("notification failed", e); }
  return json(approvalFor(id, g.user.email));
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  if (!canAccessAsset(g.user, id)) return json({ error: "not found" }, 404);
  db.prepare("UPDATE assets SET approval_from = NULL, approval_by = NULL, approval_at = NULL WHERE id = ?").run(id);
  return json(approvalFor(id, g.user.email));
}
