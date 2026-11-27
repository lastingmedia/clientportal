import { guard, json } from "@/lib/guard";
import { studioRole } from "@/lib/studio/access";
import { sessionsOn } from "@/lib/studio/closeout";
import { normDate, todayLocal } from "@/lib/studio/time";

// The day's confirmed sessions. Admins only; anyone else is refused.
export async function GET(req: Request) {
  const g = await guard(req, { owner: true });
  if ("error" in g) return g.error;
  const role = studioRole(g.user);
  if (!role) return json({ error: "forbidden" }, 403);
  const q = new URL(req.url).searchParams;
  const date = q.get("date") ? normDate(q.get("date")) : todayLocal();
  if (!date) return json({ error: "Dates look like 2026-12-31" }, 400);
  return json({ date, role, sessions: sessionsOn(date) });
}
