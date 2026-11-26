import { guard, json } from "@/lib/guard";
import { getSlots, nextAvailableDate, type Audience } from "@/lib/studio/availability";
import { refreshBusy } from "@/lib/studio/google";
import { normDate } from "@/lib/studio/time";

// Open times for a studio. `audience=public` previews exactly what a customer would be offered; `staff` is the team's view.
export async function GET(req: Request) {
  const g = await guard(req, { admin: true });
  if ("error" in g) return g.error;
  const q = new URL(req.url).searchParams;
  const roomId = Number(q.get("roomId"));
  if (!Number.isInteger(roomId) || roomId < 1) return json({ error: "roomId is required" }, 400);
  const from = q.get("from") ? normDate(q.get("from")) : "", to = q.get("to") ? normDate(q.get("to")) : "";
  if (from === null || to === null) return json({ error: "Dates look like 2026-12-31" }, 400);
  const duration = q.get("duration") ? Number(q.get("duration")) : undefined;
  if (duration !== undefined && (!Number.isInteger(duration) || duration < 5 || duration > 24 * 60)) return json({ error: "duration is minutes, from 5 to 1440" }, 400);
  const audience: Audience = q.get("audience") === "public" ? "public" : "staff";
  await refreshBusy();
  const args = { audience, durationMinutes: duration };
  return json({ slots: getSlots(roomId, from, to, args), nextDate: from ? nextAvailableDate(roomId, from, args) : "" });
}
