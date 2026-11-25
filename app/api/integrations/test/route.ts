import { guard, json } from "@/lib/guard";
import { limited } from "@/lib/ratelimit";
import { sendTest } from "@/lib/integrations";

export async function POST(req: Request) {
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  if (!g.user.admin) return json({ error: "forbidden" }, 403);
  if (limited(`hooktest:${g.user.email}`, 12, 10 * 60_000)) return json({ error: "Too many tests. Try again in a few minutes." }, 429);
  const b = await req.json().catch(() => ({}));
  if (b.target !== "slack" && b.target !== "webhook") return json({ error: "target must be slack or webhook" }, 400);
  return json(await sendTest(b.target));
}
