import { db } from "@/lib/db";
import { guard, json } from "@/lib/guard";
import { DESCRIPTION_MAX, cleanName, cleanText, getProject } from "@/lib/projects";
import { findOrCreateClient, internalClientId, setProjectClient } from "@/lib/clients";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req);
  if ("error" in g) return g.error;
  const p = getProject(g.user, id);
  return p ? json(p) : json({ error: "not found" }, 404);
}

// owners: rename, client and description, archive/unarchive, choose the cover asset
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const p = db.prepare("SELECT id, is_default FROM projects WHERE id = ?").get(id) as { id: string; is_default: number } | undefined;
  if (!p) return json({ error: "not found" }, 404);
  const b = await req.json().catch(() => ({}));
  if (b.name !== undefined) {
    const n = cleanName(b.name);
    if (!n) return json({ error: "Give the project a name (up to 120 characters)" }, 400);
    db.prepare("UPDATE projects SET name = ? WHERE id = ?").run(n, id);
  }
  // moving a project to another client changes who can see it, straight away
  if (b.clientId !== undefined || b.client !== undefined) {
    const target = typeof b.clientId === "string" && b.clientId ? b.clientId : typeof b.client === "string" && b.client.trim() ? findOrCreateClient(b.client, g.user.email) : internalClientId();
    const r = setProjectClient(id, target);
    if ("error" in r) return json({ error: r.error }, r.status);
  }
  if (b.description !== undefined) db.prepare("UPDATE projects SET description = ? WHERE id = ?").run(cleanText(b.description, DESCRIPTION_MAX), id);
  if (typeof b.archived === "boolean") {
    db.prepare("UPDATE projects SET archived = ? WHERE id = ?").run(b.archived ? 1 : 0, id);
  }
  if (b.coverAssetId !== undefined) {
    if (b.coverAssetId !== null && !db.prepare("SELECT 1 FROM assets WHERE id = ? AND project_id = ?").get(b.coverAssetId, id)) return json({ error: "asset not in this project" }, 400);
    db.prepare("UPDATE projects SET cover_asset_id = ? WHERE id = ?").run(b.coverAssetId, id);
  }
  db.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").run(Date.now(), id);
  return json({ ok: true });
}
