import { guard, json } from "@/lib/guard";
import { folderTree, getProject } from "@/lib/projects";

// The folder structure of a project, for pickers (e.g. "Move to…").
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { owner: true });
  if ("error" in g) return g.error;
  if (!getProject(g.user, id)) return json({ error: "not found" }, 404);
  return json(folderTree(g.user, id));
}
