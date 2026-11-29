import { guard, json } from "@/lib/guard";
import { clientHasService } from "@/lib/services";
import { setMappedProfiles } from "@/lib/reports/vista";
import { db } from "@/lib/db";

// The team sets which Vista Social profiles belong to a client. Owners only.
export async function PUT(req: Request) {
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as { clientId?: unknown; profileIds?: unknown };
  const clientId = String(b.clientId ?? "");
  if (!db.prepare("SELECT 1 FROM clients WHERE id = ?").get(clientId) || !clientHasService(clientId, "reports")) return json({ error: "That client doesn't have Reports switched on." }, 400);
  const ids = Array.isArray(b.profileIds) ? [...new Set(b.profileIds.map(Number))] : [];
  if (ids.some((n) => !Number.isInteger(n) || n <= 0) || ids.length > 50) return json({ error: "Profile ids must be whole numbers." }, 400);
  setMappedProfiles(clientId, ids);
  return json({ ok: true, profileIds: ids });
}
