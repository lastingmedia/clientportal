import { randomUUID } from "node:crypto";
import { db } from "./db";
import type { User } from "./auth";
import { kindOfMime, type Kind } from "./files";
import { defaultProjectId, touchAsset } from "./projects";
import { syncScopedShares } from "./shares";
import { recordStatus } from "./approvals";
import { recordEvent } from "./notify";
import { log } from "./log";

// Where a new file goes, and whether it is a new asset or the next version of one. Checked before any bytes are stored.
export type Plan = { id: string; number: number; projectId: string; folderId: string | null; before: string | null };
export function planUpload(o: { projectId?: string; folderId?: string; assetId?: string; kind: Kind }): Plan | { error: string; status: number } {
  const wantProject = o.projectId ?? "", wantFolder = o.folderId ?? "", assetId = o.assetId ?? "";
  let projectId = wantProject || (assetId ? "" : defaultProjectId()); // only a brand-new asset with no destination falls back to the catch-all project
  let folderId: string | null = null;
  if (wantProject && !db.prepare("SELECT 1 FROM projects WHERE id = ?").get(wantProject)) return { error: "project not found", status: 404 };
  if (wantFolder) {
    const f = db.prepare("SELECT project_id FROM folders WHERE id = ?").get(wantFolder) as { project_id: string } | undefined;
    if (!f || f.project_id !== projectId) return { error: "folder not found in that project", status: 404 };
    folderId = wantFolder;
  }
  if (!assetId) return { id: randomUUID(), number: 1, projectId, folderId, before: null };
  const row = db.prepare("SELECT MAX(number) AS n FROM versions WHERE asset_id = ?").get(assetId) as { n: number | null };
  if (row.n === null) return { error: "asset not found", status: 404 };
  // versions of one asset must be the same kind so compare is always like-for-like
  const first = db.prepare("SELECT mime FROM versions WHERE asset_id = ? AND number = 1").get(assetId) as { mime: string };
  const was = kindOfMime(first.mime);
  if (was !== o.kind) {
    const m = { pdf: "New versions of a PDF must be PDFs", video: "New versions of a video must be videos", image: "New versions of an image must be images" } as const;
    return { error: m[was], status: 400 };
  }
  const before = (db.prepare("SELECT status FROM assets WHERE id = ?").get(assetId) as { status: string }).status;
  return { id: assetId, number: row.n + 1, projectId, folderId, before };
}

// Record the stored file. Returns the new version's id.
export function commitUpload(user: User, plan: Plan, f: { name: string; fileName: string; mime: string; pages: number | null; size: number; duration?: number | null }): { id: string; version: number; versionId: string } {
  const { id, number, projectId, folderId, before } = plan;
  if (number === 1) db.prepare("INSERT INTO assets (id, name, project_id, folder_id, created_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run(id, f.name, projectId, folderId, user.email, Date.now());
  else {
    db.prepare("UPDATE assets SET status = 'needs_review', approval_from = NULL, approval_by = NULL, approval_at = NULL WHERE id = ?").run(id);
    if (before !== "needs_review") recordStatus(id, before, "needs_review", "system"); // a new version starts review over
  }
  const versionId = randomUUID();
  db.prepare("INSERT INTO versions (id, asset_id, number, file_name, mime, pages, size, duration) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(versionId, id, number, f.fileName, f.mime, f.pages, f.size, f.duration ?? null);
  touchAsset(id);
  syncScopedShares({ actor: user.email }); // a new file in a shared folder or project is shared automatically, and its audience hears about it
  return { id, version: number, versionId };
}

// A brand-new asset has no audience yet; only later versions notify. Never fail the upload over email.
export function announceVersion(user: User, plan: Plan) {
  if (plan.number < 2) return;
  try {
    recordEvent({ assetId: plan.id, type: "version", actor: user.email, from: plan.number - 1, to: plan.number, resetFrom: plan.before && plan.before !== "needs_review" ? plan.before : null });
  } catch (e) {
    log.error("notification failed", e);
  }
}
