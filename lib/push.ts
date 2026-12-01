import { db } from "./db";
import { ownerEmails } from "./auth";
import { log } from "./log";

// Chrome alerts for the team: when a client writes in, each team member's browser gets a notification, even with the tab closed.
// The VAPID keys identify this server to the browser push services. They're made once and kept in the database.
type Keys = { publicKey: string; privateKey: string };
const VAPID_SUBJECT = "mailto:hello@lastingmedia.com";
// the push library is plain CommonJS: load it the way Node does, so its functions are always there
// eval keeps the bundler from rewriting the call: this must be Node's own require, which is what the library needs
const nodeRequire = eval("require") as NodeRequire;
const webpush = nodeRequire("web-push") as typeof import("web-push");

export function vapidKeys(): Keys {
  const row = db.prepare("SELECT value FROM secrets WHERE name = 'vapid'").get() as { value: string } | undefined;
  if (row) return JSON.parse(row.value) as Keys;
  const k = webpush.generateVAPIDKeys();
  db.prepare("INSERT INTO secrets (name, value) VALUES ('vapid', ?)").run(JSON.stringify(k));
  return k;
}

export const pushPublicKey = () => vapidKeys().publicKey;

export function saveSubscription(email: string, sub: { endpoint: string; keys: { p256dh: string; auth: string } }) {
  db.prepare("INSERT INTO push_subscriptions (endpoint, email, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET email = excluded.email, p256dh = excluded.p256dh, auth = excluded.auth")
    .run(sub.endpoint, email, sub.keys.p256dh, sub.keys.auth, Date.now());
}

export function removeSubscription(endpoint: string) {
  db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").run(endpoint);
}

export function hasSubscription(email: string): boolean {
  return !!db.prepare("SELECT 1 FROM push_subscriptions WHERE email = ? LIMIT 1").get(email);
}

// Sends a notification to every team member's browsers. Subscriptions the browser has dropped are removed.
export async function pushToTeam(payload: { title: string; body: string; url: string; tag: string }) {
  try { await sendPush(payload); } catch (e) { log.error("Chrome alerts failed", e); }
}

async function sendPush(payload: { title: string; body: string; url: string; tag: string }) {
  const k = vapidKeys();
  webpush.setVapidDetails(VAPID_SUBJECT, k.publicKey, k.privateKey);
  const team = ownerEmails().map((e) => e.toLowerCase());
  const subs = db.prepare("SELECT endpoint, p256dh, auth, email FROM push_subscriptions").all() as { endpoint: string; p256dh: string; auth: string; email: string }[];
  for (const s of subs) {
    if (!team.includes(s.email.toLowerCase())) continue;
    try {
      const res = await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600 });
      log.error(`Chrome alert sent to ${s.email}: the push service answered ${res.statusCode}`);
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) removeSubscription(s.endpoint);
      else log.error("Chrome alert failed", e);
    }
  }
}
