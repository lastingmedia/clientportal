import { guard, json } from "@/lib/guard";
import { startSchedulerAuth } from "@/lib/scheduler/google";

// Starts the sign-in for the kickoff calendar (hello@lastingmedia.com). Admins only.
export async function POST(req: Request) {
  const g = await guard(req, { write: true, admin: true });
  if ("error" in g) return g.error;
  const r = startSchedulerAuth(g.user.email);
  return "error" in r ? json({ error: r.error }, 400) : json({ url: r.url });
}
