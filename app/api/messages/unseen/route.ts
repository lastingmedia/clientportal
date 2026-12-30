import { guard, json } from "@/lib/guard";
import { unseenForPerson } from "@/lib/messages";

export const dynamic = "force-dynamic";

// How many team replies the signed-in client hasn't opened yet. The Messages badge polls this.
export async function GET(req: Request) {
  const g = await guard(req);
  if ("error" in g) return g.error;
  if (g.user.owner) return json({ count: 0 });
  return json({ count: unseenForPerson(g.user.email) });
}
