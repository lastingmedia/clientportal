import crypto from "node:crypto";
import { log } from "./log";

// Keeps the Mailchimp audience in step with the client's onboarding choices. Two things are kept apart:
//   - "news and offers" (the main list): on the audience as a subscriber, when they've said yes;
//   - "The Lasting Press": the same audience, with the LMP tag on the subscriber.
// Needs MAILCHIMP_API_KEY (ends in -usNN, so it names the data centre) and MAILCHIMP_LIST_ID. Without them nothing is sent.
const KEY = () => (process.env.MAILCHIMP_API_KEY ?? "").trim();
const LIST = () => (process.env.MAILCHIMP_LIST_ID ?? "").trim();
const TAG = () => (process.env.MAILCHIMP_LMP_TAG ?? "LMP").trim() || "LMP";

export async function syncMailchimp(email: string, o: { marketing: boolean; lmp: boolean; name?: string }): Promise<{ ok: boolean; reason?: string }> {
  const key = KEY(), list = LIST();
  if (!key || !list) return { ok: false, reason: "Mailchimp isn't configured" };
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
    const r = await call("PUT", "", { email_address: email, status_if_new: "subscribed", status: "subscribed", ...(fname ? { merge_fields: { FNAME: fname } } : {}) });
    if (!r || !r.ok) return { ok: false, reason: `Mailchimp answered ${r?.status ?? "no response"}` };
  } else {
    // they've opted out of news: stop mailing them, if they were on the list at all
    await call("PATCH", "", { status: "unsubscribed" });
  }
  // The Lasting Press tag follows their choice
  await call("POST", "/tags", { tags: [{ name: TAG(), status: o.lmp ? "active" : "inactive" }] });
  return { ok: true };
}
