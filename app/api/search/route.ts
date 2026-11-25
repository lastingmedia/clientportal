import { guard, json } from "@/lib/guard";
import { search } from "@/lib/projects";

export async function GET(req: Request) {
  const g = await guard(req);
  if ("error" in g) return g.error;
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 100);
  if (!q) return json({ projects: [], assets: [], comments: [] });
  return json(search(g.user, q));
}
