import { guard, json } from "@/lib/guard";
import { getRoomView, updateRoom } from "@/lib/studio/setup";

// A studio is never deleted (bookings refer to it): switch it off with { active: false }.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const g = await guard(req, { write: true, admin: true });
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => ({}));
  const r = updateRoom(id, b && typeof b === "object" ? b : {});
  return "error" in r ? json({ error: r.error }, r.status) : json(getRoomView(id));
}
