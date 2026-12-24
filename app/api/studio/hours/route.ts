import { guard } from "@/lib/guard";
import { hoursCsv, studioHours } from "@/lib/studio/hours";
import { normDate } from "@/lib/studio/time";

// The studio hours report as a CSV download. Admins only.
export async function GET(req: Request) {
  const g = await guard(req, { admin: true });
  if ("error" in g) return g.error;
  const q = new URL(req.url).searchParams;
  const from = normDate(q.get("from") ?? ""), to = normDate(q.get("to") ?? "");
  if (!from || !to || from > to) return new Response("Give a valid from and to date", { status: 400 });
  const clientId = q.get("client") || undefined;
  return new Response(hoursCsv(studioHours(from, to, clientId)), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="studio-hours-${from}-to-${to}${clientId ? "-client" : ""}.csv"`, "Cache-Control": "no-store" },
  });
}
