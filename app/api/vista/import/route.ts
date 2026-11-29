import { json } from "@/lib/guard";
import { importTokenOk, importWeek } from "@/lib/reports/vista";

export const dynamic = "force-dynamic";

// The weekly job sends one week of figures per client. Needs the import token. A profile that isn't mapped to its client is refused, not stored.
export async function POST(req: Request) {
  if (!importTokenOk(req)) return json({ error: "unauthorized" }, 401);
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return json({ error: "Send the week's figures as JSON." }, 400);
  const r = importWeek(body as Record<string, unknown>);
  return "error" in r ? json({ error: r.error }, 400) : json({ saved: r.saved, skipped: r.skipped });
}
