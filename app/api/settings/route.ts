import { guard, json } from "@/lib/guard";
import { FREQUENCY_VALUES, MAX_SESSION_DAYS, MIN_SESSION_DAYS, setSetting, siteSettings } from "@/lib/settings";

export async function GET(req: Request) {
  const g = await guard(req, { owner: true });
  if ("error" in g) return g.error;
  return json(siteSettings());
}

// Site settings are for admins only.
export async function PATCH(req: Request) {
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  if (!g.user.admin) return json({ error: "forbidden" }, 403);
  const b = await req.json().catch(() => ({}));
  if (b.workspaceName !== undefined) {
    const n = typeof b.workspaceName === "string" ? b.workspaceName.replace(/\s+/g, " ").trim() : "";
    if (n.length > 60) return json({ error: "The name can be up to 60 characters" }, 400);
    setSetting("workspace_name", n);
  }
  if (b.defaultFrequency !== undefined) {
    if (!(FREQUENCY_VALUES as readonly string[]).includes(b.defaultFrequency)) return json({ error: "unknown frequency" }, 400);
    setSetting("default_frequency", b.defaultFrequency);
  }
  if (typeof b.require2fa === "boolean") setSetting("require_2fa_team", b.require2fa ? "1" : "");
  if (b.sessionDays !== undefined) {
    if (!Number.isInteger(b.sessionDays) || b.sessionDays < MIN_SESSION_DAYS || b.sessionDays > MAX_SESSION_DAYS) return json({ error: `Stay signed in for ${MIN_SESSION_DAYS} to ${MAX_SESSION_DAYS} days` }, 400);
    setSetting("session_days", String(b.sessionDays));
  }
  return json(siteSettings());
}
