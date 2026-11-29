import crypto from "node:crypto";
import { db } from "./db";
import { log } from "./log";

// Keeps the Mailchimp audience in step with the client's onboarding choices. Two things are kept apart:
//   - "news and offers" (the main list): on the audience as a subscriber, when they've said yes;
//   - "The Lasting Press": the same audience, with the LMP tag on the subscriber.
// Needs the connection from the Integrations page (API key ending in -usNN, and the audience list ID). Without it nothing is sent.
// The connection is kept by the team on the Integrations page (in the database). Environment variables still work as a fallback.
type Conn = { apiKey: string; listId: string; tag: string };
export function mailchimpConfig(): Conn {
  const r = db.prepare("SELECT value FROM secrets WHERE name = 'mailchimp'").get() as { value: string } | undefined;
  let saved: Partial<Conn> = {};
  try { saved = r ? (JSON.parse(r.value) as Partial<Conn>) : {}; } catch { saved = {}; }
  return {
    apiKey: (saved.apiKey || process.env.MAILCHIMP_API_KEY || "").trim(),
    listId: (saved.listId || process.env.MAILCHIMP_LIST_ID || "").trim(),
    tag: (saved.tag || process.env.MAILCHIMP_LMP_TAG || "LMP").trim() || "LMP",
  };
}
export function saveMailchimp(c: Conn) {
  db.prepare("INSERT INTO secrets (name, value) VALUES ('mailchimp', ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value").run(JSON.stringify(c));
}
export function mailchimpStatus(): { connected: boolean; listId: string; tag: string; keyEnding: string } {
  const c = mailchimpConfig();
  return { connected: !!c.apiKey && !!c.listId, listId: c.listId, tag: c.tag, keyEnding: c.apiKey ? c.apiKey.slice(-6) : "" };
}
// Checks the key and the list with Mailchimp before it's saved.
export async function checkMailchimp(c: Conn): Promise<{ ok: true } | { error: string }> {
  const dc = c.apiKey.split("-").pop();
  if (!dc || !/^us\d+$/.test(dc)) return { error: "The API key should end in a data centre, like -us21." };
  if (!/^[a-zA-Z0-9]{4,20}$/.test(c.listId)) return { error: "The list ID is a short code from your Mailchimp audience settings." };
  const ping = await fetch(`https://${dc}.api.mailchimp.com/3.0/ping`, { headers: { Authorization: `Basic ${Buffer.from(`lasting:${c.apiKey}`).toString("base64")}` }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!ping || !ping.ok) return { error: "Mailchimp didn't accept that API key." };
  const list = await fetch(`https://${dc}.api.mailchimp.com/3.0/lists/${encodeURIComponent(c.listId)}?fields=id`, { headers: { Authorization: `Basic ${Buffer.from(`lasting:${c.apiKey}`).toString("base64")}` }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!list || !list.ok) return { error: "Mailchimp doesn't have an audience with that list ID for this key." };
  return { ok: true };
}

export async function syncMailchimp(email: string, o: { marketing: boolean; lmp: boolean; name?: string }): Promise<{ ok: boolean; reason?: string }> {
  const { apiKey: key, listId: list, tag: tagName } = mailchimpConfig();
  if (!key || !list) { log.error("Mailchimp isn't connected: the Mailchimp subscription was not updated for " + email); return { ok: false, reason: "Mailchimp isn't connected" }; }
  const dc = key.split("-").pop();
  if (!dc || !/^us\d+$/.test(dc)) return { ok: false, reason: "MAILCHIMP_API_KEY should end in a data centre, like -us21" };
  const hash = crypto.createHash("md5").update(email.trim().toLowerCase()).digest("hex");
  const base = `https://${dc}.api.mailchimp.com/3.0/lists/${encodeURIComponent(list)}/members/${hash}`;
  const call = async (method: string, path: string, body: unknown) => {
    const res = await fetch(`${base}${path}`, {
      method, headers: { Authorization: `Basic ${Buffer.from(`lasting:${key}`).toString("base64")}`, "Content-Type": "application/json" },
      body: JSON.stringify(body), signal: AbortSignal.timeout(20_000),
    }).catch((e: Error) => { log.error("mailchimp request failed", e); return null; });
    return res;
  };
  const fname = (o.name ?? "").trim().split(/\s+/)[0] ?? "";
  if (o.marketing || o.lmp) {
    // on the main list, subscribed (they asked for it)
    let r = await call("PUT", "", { email_address: email, status_if_new: "subscribed", status: "subscribed", ...(fname ? { merge_fields: { FNAME: fname } } : {}) });
    if (r && r.status === 400 && fname) {
      // an audience without a first-name field refuses the merge field: subscribe without it
      r = await call("PUT", "", { email_address: email, status_if_new: "subscribed", status: "subscribed" });
    }
    if (!r || !r.ok) {
      const detail = r ? String(await r.text().catch(() => "")).slice(0, 300) : "";
      const reason = `Mailchimp answered ${r?.status ?? "no response"}${detail ? `: ${detail}` : ""}`;
      log.error(`Mailchimp sync failed for a subscriber: ${reason}`);
      return { ok: false, reason };
    }
  } else {
    // they've opted out of news: stop mailing them, if they were on the list at all
    await call("PATCH", "", { status: "unsubscribed" });
  }
  // The Lasting Press tag follows their choice
  const t = await call("POST", "/tags", { tags: [{ name: tagName, status: o.lmp ? "active" : "inactive" }] });
  if (!t || !t.ok) log.error(`Mailchimp tag "${tagName}" was not set for a subscriber: ${t ? `answered ${t.status}: ${String(await t.text().catch(() => "")).slice(0, 300)}` : "no response"}`);
  return { ok: true };
}
