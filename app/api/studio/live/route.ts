import { guard, json } from "@/lib/guard";
import { goLive } from "@/lib/studio/live";

export const dynamic = "force-dynamic";

// Admin only: ends the post-import pause, so charges, reminders, calendar sync and customer booking start.
export async function POST(req: Request) {
  const g = await guard(req, { write: true, admin: true });
  if ("error" in g) return g.error;
  const r = goLive(g.user.email);
  return r.ok ? json({ ok: true }) : json({ error: r.error }, 409);
}
