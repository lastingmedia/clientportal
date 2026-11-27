import { json, sameOrigin } from "@/lib/guard";
import { tooMany } from "@/lib/studio/gate";
import { customerCancel } from "@/lib/studio/manage";
import { PAUSED_MESSAGE, studioPaused } from "@/lib/studio/live";
import { kickCalendarSync } from "@/lib/studio/sync";

export const dynamic = "force-dynamic";

// Cancels, and refunds under the cancellation policy (at least the cutoff before the start).
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!sameOrigin(req)) return json({ error: "forbidden" }, 403);
  if (studioPaused()) return json({ error: "Changes to bookings are not open yet. Please contact us." }, 503);
  if (tooMany(req, token, "act")) return json({ error: "Too many attempts. Please try again later or contact us." }, 429);
  const r = await customerCancel(token);
  if ("error" in r) return json({ error: r.error }, r.status);
  kickCalendarSync(); // the calendar event is removed
  return json(r);
}
