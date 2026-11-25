import { guard, json } from "@/lib/guard";
import { cleanName, createFolder } from "@/lib/projects";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => ({}));
  const name = cleanName(b.name);
  if (!name) return json({ error: "Give the folder a name (up to 120 characters)" }, 400);
  const parentId = typeof b.parentId === "string" && b.parentId ? b.parentId : null;
  const r = createFolder(id, parentId, name, g.user.email);
  return "error" in r ? json({ error: r.error }, r.status) : json({ id: r.id }, 201);
}
