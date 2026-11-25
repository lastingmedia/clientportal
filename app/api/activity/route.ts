import { guard, json } from "@/lib/guard";
import { recentActivity } from "@/lib/projects";

export async function GET(req: Request) {
  const g = await guard(req);
  if ("error" in g) return g.error;
  return json(recentActivity(g.user));
}
