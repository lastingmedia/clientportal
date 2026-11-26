import { json } from "@/lib/guard";
import { refreshBusy } from "@/lib/studio/google";
import { tooMany } from "@/lib/studio/gate";
import { customerSlots } from "@/lib/studio/manage";

export const dynamic = "force-dynamic";

// Times this booking could move to (its own length; the booking's current slot counts as free).
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (tooMany(req, token, "read")) return json({ error: "Too many requests." }, 429);
  await refreshBusy();
  const q = new URL(req.url).searchParams;
  const r = customerSlots(token, q.get("from"), q.get("to"));
  return "error" in r ? json({ error: r.error }, r.status) : json(r);
}
