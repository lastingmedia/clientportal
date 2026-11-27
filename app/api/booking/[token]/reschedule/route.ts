import { json, sameOrigin } from "@/lib/guard";
import { refreshBusy } from "@/lib/studio/google";
import { tooMany } from "@/lib/studio/gate";
import { customerReschedule } from "@/lib/studio/manage";
import { PAUSED_MESSAGE, studioPaused } from "@/lib/studio/live";
import { kickCalendarSync } from "@/lib/studio/sync";

export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!sameOrigin(req)) return json({ error: "forbidden" }, 403);
  if (studioPaused()) return json({ error: "Changes to bookings are not open yet. Please contact us." }, 503);
  if (tooMany(req, token, "act")) return json({ error: "Too many attempts. Please try again later or contact us." }, 429);
  const b = await req.json().catch(() => ({}));
  await refreshBusy();
  const r = customerReschedule(token, b?.startAt);
  if ("error" in r) return json({ error: r.error, reason: r.reason }, r.status);
  kickCalendarSync(); // the calendar event moves with it
  return json(r);
}
