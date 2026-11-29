import { guard, json } from "@/lib/guard";
import { onboardingPending } from "@/lib/onboarding";

// How many setup steps the signed-in person still has to finish. The app checks this on every page change.
export async function GET(req: Request) {
  const g = await guard(req);
  if ("error" in g) return g.error;
  return json({ pending: onboardingPending(g.user) });
}
