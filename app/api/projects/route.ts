import { guard, json } from "@/lib/guard";
import { PROJECT_FILTERS, PROJECT_SORTS, cleanName, createProject, listProjects, type ProjectFilter, type ProjectSort } from "@/lib/projects";

export async function GET(req: Request) {
  const g = await guard(req);
  if ("error" in g) return g.error;
  const sp = new URL(req.url).searchParams;
  const filter = PROJECT_FILTERS.find((f) => f === sp.get("filter")) as ProjectFilter | undefined;
  const sort = PROJECT_SORTS.find((s) => s === sp.get("sort")) as ProjectSort | undefined;
  return json(listProjects(g.user, { q: (sp.get("q") ?? "").slice(0, 100), filter, sort }));
}

export async function POST(req: Request) {
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const body = await req.json().catch(() => ({}));
  const n = cleanName(body.name);
  if (!n) return json({ error: "Give the project a name (up to 120 characters)" }, 400);
  const id = createProject(n, g.user.email, body);
  return typeof id === "string" ? json({ id }, 201) : json({ error: id.error }, id.status);
}
