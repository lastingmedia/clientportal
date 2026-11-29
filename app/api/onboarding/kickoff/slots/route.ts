import { currentUser } from "@/lib/auth";
import { clientsOfPerson } from "@/lib/clients";
import { json } from "@/lib/guard";
import { kickoffSlots } from "@/lib/scheduler/google";

export const dynamic = "force-dynamic";

// The times a client can pick for their kickoff call. Only the client's own people (or the team) can see them.
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return json({ error: "unauthorized" }, 401);
  const clientId = new URL(req.url).searchParams.get("clientId") ?? "";
  if (!user.owner && !clientsOfPerson(user.email).some((c) => c.id === clientId)) return json({ error: "forbidden" }, 403);
  return json(await kickoffSlots());
}
