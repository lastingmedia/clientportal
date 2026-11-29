import { guard, json } from "@/lib/guard";
import { canReports } from "@/lib/reports/access";
import { PROVIDERS, listOptions, setTarget, type Provider } from "@/lib/reports/google";

// Chooses which GA4 property or YouTube channel a client's reports show. The choice must be one the client's Google account can read.
export async function PUT(req: Request) {
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as { clientId?: unknown; provider?: unknown; id?: unknown };
  const clientId = String(b.clientId ?? ""), provider = String(b.provider ?? "") as Provider, id = String(b.id ?? "");
  if (!canReports(g.user, clientId)) return json({ error: "forbidden" }, 403);
  if (!PROVIDERS.includes(provider) || !id) return json({ error: "Choose a property or channel." }, 400);
  const options = await listOptions(clientId);
  const chosen = (provider === "ga4" ? options.ga4 : options.youtube).find((o) => o.id === id);
  if (!chosen) return json({ error: options.error ?? "That isn't one of this Google account's choices. Connect the right account and try again." }, 400);
  setTarget(clientId, provider, chosen.id, chosen.name);
  return json({ ok: true });
}
