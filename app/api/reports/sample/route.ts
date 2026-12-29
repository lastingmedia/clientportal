import { guard, json } from "@/lib/guard";
import { setSampleClient } from "@/lib/reports/vista";

// Team only: show (or stop showing) made-up Vista figures for one client, for demos. Nothing is written to the client's real figures.
export async function PUT(req: Request) {
  const g = await guard(req, { write: true, admin: true });
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as { clientId?: unknown; on?: unknown };
  const clientId = String(b.clientId ?? "");
  if (!clientId || typeof b.on !== "boolean") return json({ error: "Send a clientId and on: true or false." }, 400);
  setSampleClient(clientId, b.on);
  return json({ ok: true, on: b.on });
}
