import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import { db } from "./db";
import { getSetting, setSetting, workspaceName } from "./settings";
import { personName } from "./format";
import { log } from "./log";

// What can be sent to Slack or a webhook. Team-only (internal) comments are never among them.
export const HOOK_EVENTS = [
  { key: "comment", label: "New comments" },
  { key: "reply", label: "Replies" },
  { key: "resolved", label: "Comments resolved or reopened" },
  { key: "status", label: "Status changes (approved, changes requested)" },
  { key: "approval_request", label: "Approval requested from someone" },
  { key: "version", label: "New versions uploaded" },
  { key: "asset_added", label: "New files added to shared folders" },
] as const;
export type HookEvent = (typeof HOOK_EVENTS)[number]["key"];
const DEFAULT_EVENTS: HookEvent[] = ["comment", "status", "approval_request", "version"];

export const enabledEvents = (): HookEvent[] => {
  const raw = getSetting("hook_events");
  if (raw === null) return DEFAULT_EVENTS;
  const keys = raw.split(",").filter(Boolean);
  return HOOK_EVENTS.map((e) => e.key).filter((k) => keys.includes(k));
};
export const setEnabledEvents = (keys: string[]) => setSetting("hook_events", keys.filter((k) => HOOK_EVENTS.some((e) => e.key === k)).join(",") || "none");

// ---- is this address safe to call from the server? (no internal networks, no cloud metadata) -------------------
const priv4 = (a: string) => { const [p, q] = a.split(".").map(Number); return p === 10 || p === 127 || p === 0 || (p === 169 && q === 254) || (p === 172 && q >= 16 && q <= 31) || (p === 192 && q === 168) || (p === 100 && q >= 64 && q <= 127) || p >= 224; };
const priv6 = (a: string) => { const x = a.toLowerCase(); return x === "::1" || x === "::" || x.startsWith("fc") || x.startsWith("fd") || x.startsWith("fe8") || x.startsWith("fe9") || x.startsWith("fea") || x.startsWith("feb") || (x.startsWith("::ffff:") && priv4(x.slice(7))); };
const allowPrivate = () => process.env.ALLOW_PRIVATE_WEBHOOKS === "1"; // tests and private networks only

export async function checkUrl(raw: string, kind: "slack" | "webhook"): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  let u: URL;
  try { u = new URL(raw); } catch { return { ok: false, error: "That isn't a valid web address" }; }
  if (!allowPrivate() && u.protocol !== "https:") return { ok: false, error: "The address must start with https://" };
  if (u.username || u.password) return { ok: false, error: "Remove the username and password from the address" };
  if (kind === "slack" && !allowPrivate() && !/^hooks\.slack(-gov)?\.com$/i.test(u.hostname)) return { ok: false, error: "A Slack webhook address looks like https://hooks.slack.com/services/…" };
  if (!allowPrivate()) {
    const host = u.hostname.replace(/^\[|\]$/g, "");
    const addrs = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => [])).map((a) => a.address);
    if (!addrs.length) return { ok: false, error: "That address couldn't be found" };
    if (addrs.some((a) => (net.isIPv4(a) ? priv4(a) : priv6(a)))) return { ok: false, error: "That address points to a private network, which isn't allowed" };
  }
  return { ok: true, url: u };
}

// ---- building the message ------------------------------------------------------------------------------------
type Info = { event: HookEvent; actorName: string; actorEmail: string; asset: { id: string; name: string; version: number | null }; project: { id: string; name: string } | null; text: string; detail: string | null };
const clip = (s: string, n = 220) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };

export function info(ev: { assetId: string; type: string; actor: string; commentId?: string; text?: string; from?: unknown; to?: unknown; internal?: boolean }): Info | null {
  const key = ev.type === "reopened" ? "resolved" : ev.type;
  if (!HOOK_EVENTS.some((e) => e.key === key) || ev.internal) return null;
  const a = db.prepare("SELECT a.id, a.name, a.project_id, (SELECT name FROM projects p WHERE p.id = a.project_id) AS pname, (SELECT MAX(number) FROM versions v WHERE v.asset_id = a.id) AS ver FROM assets a WHERE a.id = ?").get(ev.assetId) as { id: string; name: string; project_id: string; pname: string; ver: number } | undefined;
  if (!a) return null;
  const u = db.prepare("SELECT name FROM users WHERE email = ?").get(ev.actor) as { name: string | null } | undefined;
  let text = ev.text ?? "", detail: string | null = null;
  if (ev.commentId) { // comment events: say which version, and never carry a team-only comment out
    const c = db.prepare("SELECT c.text, c.internal, v.number FROM comments c JOIN versions v ON v.id = c.version_id WHERE c.id = ?").get(ev.commentId) as { text: string; internal: number; number: number } | undefined;
    if (!c || c.internal) return null;
    text = c.text; a.ver = c.number;
  }
  if (key === "status") detail = `${String(ev.from)} → ${String(ev.to)}`;
  if (key === "version") detail = `v${String(ev.to)}`;
  return { event: key as HookEvent, actorName: u?.name?.trim() || personName(ev.actor), actorEmail: ev.actor, asset: { id: a.id, name: a.name, version: a.ver }, project: a.pname ? { id: a.project_id, name: a.pname } : null, text: clip(text), detail };
}

const STATUS: Record<string, string> = { needs_review: "Needs review", changes_requested: "Changes requested", approved: "Approved" };
const verb: Record<HookEvent, string> = { comment: "commented on", reply: "replied on", resolved: "updated a comment on", status: "changed the status of", approval_request: "asked for approval on", version: "uploaded a new version of", asset_added: "added" };
const base = () => (process.env.APP_URL ?? "").replace(/\/$/, "");
const slackEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function slackBody(i: Info) {
  const link = `<${base()}/asset/${i.asset.id}|${slackEsc(i.asset.name)}>`;
  let line = `*${slackEsc(i.actorName)}* ${verb[i.event]} ${link}${i.project ? ` _(${slackEsc(i.project.name)})_` : ""}`;
  if (i.event === "status" && i.detail) line += `: ${i.detail.split(" → ").map((s) => STATUS[s] ?? s).join(" → ")}`;
  else if (i.event === "version" && i.detail) line = `*${slackEsc(i.actorName)}* uploaded *${i.detail}* of ${link}${i.project ? ` _(${slackEsc(i.project.name)})_` : ""}`;
  else if (i.text && (i.event === "comment" || i.event === "reply" || i.event === "resolved")) line += `\n> ${slackEsc(i.text)}`;
  return { text: line };
}
function hookBody(i: Info, id: string) {
  return { id, event: i.event, at: new Date().toISOString(), site: workspaceName(),
    actor: { name: i.actorName, email: i.actorEmail },
    asset: { id: i.asset.id, name: i.asset.name, version: i.asset.version, url: `${base()}/asset/${i.asset.id}` },
    project: i.project ? { id: i.project.id, name: i.project.name, url: `${base()}/project/${i.project.id}` } : null,
    text: i.text || null, detail: i.detail };
}

// ---- sending -------------------------------------------------------------------------------------------------
type Result = { ok: boolean; status: number | null; message: string; at: number };
async function post(kind: "slack" | "webhook", rawUrl: string, body: object, secret?: string | null, event = "test", id = crypto.randomUUID()): Promise<Result> {
  const chk = await checkUrl(rawUrl, kind);
  if (!chk.ok) return { ok: false, status: null, message: chk.error, at: Date.now() };
  const payload = JSON.stringify(body);
  const headers: Record<string, string> = { "Content-Type": "application/json", "User-Agent": "ReviewPortal-Webhook/1", "X-Review-Event": event, "X-Review-Delivery": id };
  if (secret) headers["X-Review-Signature"] = "sha256=" + crypto.createHmac("sha256", secret).update(payload).digest("hex");
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(chk.url, { method: "POST", headers, body: payload, redirect: "error", signal: AbortSignal.timeout(6000) }); // a redirect could lead somewhere private: never follow
      if (r.ok) return { ok: true, status: r.status, message: "Delivered", at: Date.now() };
      if (r.status < 500 && r.status !== 429) return { ok: false, status: r.status, message: `The other end answered ${r.status}`, at: Date.now() };
    } catch (e) {
      if (attempt === 1) return { ok: false, status: null, message: `Couldn't reach it (${(e as Error).name === "TimeoutError" ? "timed out" : "connection failed"})`, at: Date.now() };
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return { ok: false, status: null, message: "The other end kept answering with an error", at: Date.now() };
}
const remember = (kind: string, r: Result) => setSetting(`hook_last_${kind}`, JSON.stringify(r));
export const lastResult = (kind: string): Result | null => { try { return JSON.parse(getSetting(`hook_last_${kind}`) ?? "null"); } catch { return null; } };

const recent = new Map<string, number>();
// Called for every recorded event. Never blocks the person's action and never throws.
export function emit(ev: Parameters<typeof info>[0]) {
  try {
    const slack = getSetting("slack_webhook"), hook = getSetting("webhook_url");
    if (!slack && !hook) return;
    const i = info(ev);
    if (!i || !enabledEvents().includes(i.event)) return;
    const dupe = `${i.event}:${ev.assetId}:${ev.commentId ?? ''}:${i.detail ?? ''}`, now = Date.now(); // the same thing recorded twice in a moment (a file in two shared folders) is sent once
    if ((recent.get(dupe) ?? 0) > now - 8000) return;
    recent.set(dupe, now); if (recent.size > 200) for (const [k, t] of recent) if (t < now - 8000) recent.delete(k);
    const id = crypto.randomUUID();
    if (slack) void post("slack", slack, slackBody(i), null, i.event, id).then((r) => remember("slack", r)).catch((e) => log.error("slack delivery failed", e));
    if (hook) void post("webhook", hook, hookBody(i, id), getSetting("webhook_secret"), i.event, id).then((r) => remember("webhook", r)).catch((e) => log.error("webhook delivery failed", e));
  } catch (e) { log.error("integration emit failed", e); }
}

export async function sendTest(kind: "slack" | "webhook"): Promise<Result> {
  const url = getSetting(kind === "slack" ? "slack_webhook" : "webhook_url");
  if (!url) return { ok: false, status: null, message: "Add an address first", at: Date.now() };
  const i: Info = { event: "comment", actorName: "Your test", actorEmail: "test@example.com", asset: { id: "test", name: "Test file.png", version: 1 }, project: { id: "test", name: "Test project" }, text: "This is a test message from your review site.", detail: null };
  const r = kind === "slack" ? await post("slack", url, slackBody(i), null, "test") : await post("webhook", url, { ...hookBody(i, crypto.randomUUID()), event: "test" }, getSetting("webhook_secret"), "test");
  remember(kind, r);
  return r;
}

// Route a client's portal chat to that client's dedicated Slack channel. This is intentionally
// one-way: replies still happen in the portal until a Slack app/event endpoint is configured.
export async function sendClientChat(clientId: string, clientName: string, actorName: string, body: string, webhook: string | null): Promise<Result | null> {
  if (!webhook) return null;
  const id = crypto.randomUUID();
  const text = `*${slackEsc(clientName)}* — *${slackEsc(actorName)}* sent a portal message:\n> ${slackEsc(clip(body, 1200))}\n<${base()}/?client=${encodeURIComponent(clientId)}|Open the client portal>`;
  const result = await post("slack", webhook, { text }, null, "client_message", id);
  if (!result.ok) log.error("client Slack delivery failed", { clientId, message: result.message });
  return result;
}
