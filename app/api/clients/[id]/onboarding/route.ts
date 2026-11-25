import { getClient } from "@/lib/clients";
import { guard, json } from "@/lib/guard";
import { onboardingFor } from "@/lib/onboarding";

// The checklist for one client: its own people and the team can read it; no one else can tell the client exists.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req);
  if ("error" in g) return g.error;
  if (!getClient(g.user, id)) return json({ error: "not found" }, 404);
  return json(onboardingFor(id));
}
