import crypto from "node:crypto";
import { guard, json } from "@/lib/guard";
import { HOOK_EVENTS, checkUrl, enabledEvents, lastResult, setEnabledEvents } from "@/lib/integrations";
import { getSetting, setSetting } from "@/lib/settings";

// The address is a credential (anyone with a Slack webhook address can post to the channel), so it is never sent back whole.
const mask = (u: string | null) => { if (!u) return null; try { const x = new URL(u); return `${x.protocol}//${x.host}/…${u.slice(-4)}`; } catch { return "(set)"; } };
const view = (secretOnce?: string) => ({
  slack: mask(getSetting("slack_webhook")), webhook: mask(getSetting("webhook_url")), hasSecret: !!getSetting("webhook_secret"), secret: secretOnce ?? null,
  events: enabledEvents(), allEvents: HOOK_EVENTS, last: { slack: lastResult("slack"), webhook: lastResult("webhook") },
});

export async function GET(req: Request) {
  const g = await guard(req);
  if ("error" in g) return g.error;
  if (!g.user.admin) return json({ error: "forbidden" }, 403);
  return json(view());
}

// { slack?: url | "", webhook?: url | "", newSecret?: true, events?: string[] }
export async function PATCH(req: Request) {
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  if (!g.user.admin) return json({ error: "forbidden" }, 403);
  const b = await req.json().catch(() => ({}));
  let secret: string | undefined;
  for (const [field, key, kind] of [["slack", "slack_webhook", "slack"], ["webhook", "webhook_url", "webhook"]] as const) {
    if (b[field] === undefined) continue;
    const v = typeof b[field] === "string" ? b[field].trim() : "";
    if (v) {
      const c = await checkUrl(v, kind);
      if (!c.ok) return json({ error: c.error }, 400);
      setSetting(key, c.url.toString());
    } else setSetting(key, null);
  }
  if (b.newSecret === true || (typeof b.webhook === "string" && b.webhook.trim() && !getSetting("webhook_secret"))) { secret = crypto.randomBytes(24).toString("hex"); setSetting("webhook_secret", secret); }
  if (Array.isArray(b.events)) setEnabledEvents(b.events.filter((x: unknown) => typeof x === "string"));
  return json(view(secret)); // the signing secret is shown this once
}
