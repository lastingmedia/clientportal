import { getClient } from "@/lib/clients";
import { guard, json } from "@/lib/guard";
import { onboardingFor, saveStep } from "@/lib/onboarding";

// Save answers and/or mark a step done. The rules (who may do what) live in saveStep.
export async function PUT(req: Request, { params }: { params: Promise<{ id: string; step: string }> }) {
  const { id, step } = await params;
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  if (!getClient(g.user, id)) return json({ error: "not found" }, 404);
  const body = await req.json().catch(() => ({}));
  const r = saveStep(g.user, id, step, body && typeof body === "object" ? body : {});
  return "error" in r ? json({ error: r.error }, r.status) : json(onboardingFor(id));
}
