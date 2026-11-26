import { guard, json } from "@/lib/guard";
import { getGoogleSettings, getStudioDetails, getStudioSettings, saveStudioSettings } from "@/lib/studio/setup";
import { studioTz } from "@/lib/studio/time";

export async function GET(req: Request) {
  const g = await guard(req, { admin: true });
  if ("error" in g) return g.error;
  return json({ ...getStudioSettings(), ...getGoogleSettings(), ...getStudioDetails(), timezone: studioTz() });
}

export async function PUT(req: Request) {
  const g = await guard(req, { write: true, admin: true });
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => ({}));
  const r = saveStudioSettings(b && typeof b === "object" ? b : {});
  return "error" in r ? json({ error: r.error }, r.status) : json({ ...r, ...getGoogleSettings(), ...getStudioDetails(), timezone: studioTz() });
}
