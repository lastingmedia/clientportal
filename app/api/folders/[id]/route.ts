import { guard, json } from "@/lib/guard";
import { cleanName, deleteFolder, updateFolder } from "@/lib/projects";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => ({}));
  const patch: { name?: string; parentId?: string | null } = {};
  if (b.name !== undefined) { const n = cleanName(b.name); if (!n) return json({ error: "Give the folder a name (up to 120 characters)" }, 400); patch.name = n; }
  if (b.parentId !== undefined) patch.parentId = typeof b.parentId === "string" && b.parentId ? b.parentId : null;
  const r = updateFolder(id, patch, g.user.email);
  return "error" in r ? json({ error: r.error }, r.status) : json({ ok: true });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const r = deleteFolder(id);
  return "error" in r ? json({ error: r.error }, r.status) : json({ ok: true });
}
