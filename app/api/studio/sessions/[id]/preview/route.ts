import { guard, json } from "@/lib/guard";
import { canCloseOut } from "@/lib/studio/access";
import { loadBooking } from "@/lib/studio/bookings";
import { build, needsTotalConfirmation, storePreview } from "@/lib/studio/closeout";

// Works out the charge from the form and stores it server-side. Nothing is charged until the token comes back to /charge.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const b = loadBooking(id);
  if (!b || !canCloseOut(g.user, b)) return json({ error: "not found" }, 404);
  const input = await req.json().catch(() => ({}));
  const built = build(b, input && typeof input === "object" ? input : {});
  if ("error" in built) return json({ error: built.error }, built.status);
  return json({ token: built.totalCents > 0 ? storePreview(id, g.user.email, built) : null, built, needsConfirmation: needsTotalConfirmation(built.totalCents) });
}
