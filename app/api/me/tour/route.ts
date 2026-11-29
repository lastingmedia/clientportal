import { guard, json } from "@/lib/guard";
import { markTourSeen } from "@/lib/tour";

// Records that this person has finished or left the first-visit tour, so it isn't shown again on their next visit.
export async function POST(req: Request) {
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  markTourSeen(g.user.email);
  return json({ ok: true });
}
