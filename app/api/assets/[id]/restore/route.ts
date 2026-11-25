import { db } from "@/lib/db";
import { guard, json } from "@/lib/guard";
import { touchAsset } from "@/lib/projects";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const r = db.prepare("UPDATE assets SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL").run(id);
  if (!r.changes) return json({ error: "not found" }, 404);
  touchAsset(id);
  return json({ ok: true });
}
