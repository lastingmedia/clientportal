import { guard, json } from "@/lib/guard";
import { importLegacy } from "@/lib/studio/legacy";

export const dynamic = "force-dynamic";
const MAX_BYTES = 60 * 1024 * 1024;

// Admin only. { data, dryRun, confirmReset }: a dry run reports what would happen and writes nothing; a real run is all or nothing.
export async function POST(req: Request) {
  const g = await guard(req, { write: true, admin: true });
  if ("error" in g) return g.error;
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return json({ error: "That file is too large." }, 413);
  const b = await req.json().catch(() => null);
  if (!b || typeof b !== "object" || !("data" in b)) return json({ error: "Choose the export file first." }, 400);
  const { data, dryRun, confirmReset } = b as { data: unknown; dryRun?: unknown; confirmReset?: unknown };
  try {
    return json(importLegacy(data, { dryRun: dryRun !== false, confirmReset: typeof confirmReset === "string" ? confirmReset : "", actor: g.user.email }));
  } catch (e) {
    console.error("studio import failed", e); // the transaction rolled back, so nothing was written
    return json({ error: "The import failed unexpectedly and nothing was changed. See the server log." }, 500);
  }
}
