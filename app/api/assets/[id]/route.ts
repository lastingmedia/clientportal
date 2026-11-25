import { db } from "@/lib/db";
import { canAccessAsset } from "@/lib/auth";
import { guard, json } from "@/lib/guard";
import { recordEvent } from "@/lib/notify";
import { cleanName, moveAsset, touchAsset } from "@/lib/projects";
import { approvalFor, recordStatus } from "@/lib/approvals";

const STATUSES = ["needs_review", "changes_requested", "approved"];

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req);
  if ("error" in g) return g.error;
  // 404 (not 403) for assets the caller can't see, so ids can't be probed
  if (!canAccessAsset(g.user, id)) return json({ error: "not found" }, 404);
  const asset = db.prepare("SELECT id, name, status, project_id AS projectId, folder_id AS folderId, deleted_at AS deletedAt FROM assets WHERE id = ?").get(id);
  if (!asset) return json({ error: "not found" }, 404);
  const versions = db.prepare("SELECT id, number, file_name, mime, pages, size FROM versions WHERE asset_id = ? ORDER BY number").all(id);
  return json({ ...asset, versions, approval: approvalFor(id, g.user.email) });
}

// status: anyone who can open the asset (reviewers approve / request changes).
// name, folder, project: owners only.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  if (!canAccessAsset(g.user, id)) return json({ error: "not found" }, 404);
  const b = await req.json().catch(() => ({}));
  const before = db.prepare("SELECT status FROM assets WHERE id = ?").get(id) as { status: string } | undefined;
  if (!before) return json({ error: "not found" }, 404);

  const managing = b.name !== undefined || b.projectId !== undefined || b.folderId !== undefined;
  if (managing && !g.user.owner) return json({ error: "forbidden" }, 403);

  if (b.status !== undefined) {
    if (!STATUSES.includes(b.status)) return json({ error: "bad status" }, 400);
    db.prepare("UPDATE assets SET status = ? WHERE id = ?").run(b.status, id);
    if (before.status !== b.status) {
      recordStatus(id, before.status, b.status, g.user.email);
      // a decision answers any pending "please approve" request
      if (b.status !== "needs_review") db.prepare("UPDATE assets SET approval_from = NULL, approval_by = NULL, approval_at = NULL WHERE id = ?").run(id);
      try {
        recordEvent({ assetId: id, type: "status", actor: g.user.email, from: before.status, to: b.status });
      } catch (e) {
        (await import("@/lib/log")).log.error("notification failed", e);
      }
    }
  }
  if (b.name !== undefined) {
    const name = cleanName(b.name, 200);
    if (!name) return json({ error: "name must be 1 to 200 characters" }, 400);
    db.prepare("UPDATE assets SET name = ? WHERE id = ?").run(name, id);
  }
  if (b.projectId !== undefined || b.folderId !== undefined) {
    const r = moveAsset(id, { projectId: b.projectId ?? undefined, folderId: b.folderId }, g.user.email);
    if ("error" in r) return json({ error: r.error }, r.status);
  }
  touchAsset(id);
  return json({ ok: true });
}

// Soft delete: the asset moves to "Recently Deleted" and disappears for everyone but owners. Files stay.
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const r = db.prepare("UPDATE assets SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL").run(Date.now(), id);
  return r.changes ? json({ ok: true }) : json({ error: "not found" }, 404);
}
