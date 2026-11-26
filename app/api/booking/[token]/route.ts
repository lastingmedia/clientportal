import { json } from "@/lib/guard";
import { tooMany } from "@/lib/studio/gate";
import { manageView } from "@/lib/studio/manage";

export const dynamic = "force-dynamic";

// A booking by its private link. The link is the credential; nothing here reveals the booking's id or the customer's contact details.
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (tooMany(req, token, "read")) return json({ error: "Too many requests." }, 429);
  const v = manageView(token);
  return v ? json(v) : json({ error: "Booking not found." }, 404);
}
