import crypto from "node:crypto";
import { db } from "./db";
import { avatarUrl, canAccessAsset, ownerEmails, type User } from "./auth";
import { personName } from "./format";
import { sendMail } from "./mail";
import { INSTANCE_ID } from "./lease";
import { log } from "./log";
import { defaultFrequency } from "./settings";
import { emit } from "./integrations";
import { displayName } from "./names";
import { alertStillRelevant, isAlert } from "./alerts";

export const FREQUENCIES = ["instant", "15m", "hourly", "daily", "off"] as const;
export type Frequency = (typeof FREQUENCIES)[number];
export const FREQUENCY_LABEL: Record<Frequency, string> = {
  instant: "As it happens (within a minute)", "15m": "Digest every 15 minutes", hourly: "Hourly digest", daily: "Daily digest", off: "Off",
};
const WINDOW_MS: Record<Exclude<Frequency, "off">, number> = { instant: 0, "15m": 15 * 60_000, hourly: 3_600_000, daily: 86_400_000 };
const STATUS_LABEL: Record<string, string> = { needs_review: "Needs review", changes_requested: "Changes requested", approved: "Approved" };
const MAX_ITEMS = 50;
const MAX_ATTEMPTS = 5;

type Row = { id: number; recipient: string; asset_id: string | null; project_id: string | null; client_id: string | null; type: string; actor: string; comment_id: string | null; snippet: string | null; detail: string | null; created_at: number; attempts: number };

export function getFrequency(email: string): Frequency {
  const r = db.prepare("SELECT frequency FROM notification_prefs WHERE email = ?").get(email) as { frequency: Frequency } | undefined;
  return r && FREQUENCIES.includes(r.frequency) ? r.frequency : defaultFrequency();
}
export function setFrequency(email: string, f: Frequency) {
  db.prepare("INSERT INTO notification_prefs (email, frequency) VALUES (?, ?) ON CONFLICT(email) DO UPDATE SET frequency = excluded.frequency").run(email, f);
}

function canSeeProject(user: User, projectId: string): boolean {
  if (!db.prepare("SELECT 1 FROM projects WHERE id = ?").get(projectId)) return false;
  if (user.owner) return true;
  return !!db.prepare(
    `SELECT 1 FROM share_assets sa JOIN assets a ON a.id = sa.asset_id JOIN shares s ON s.id = sa.share_id JOIN share_reviewers r ON r.share_id = s.id
     WHERE a.project_id = ? AND a.deleted_at IS NULL AND r.email = ? AND s.enabled = 1 AND (s.expires_at IS NULL OR s.expires_at > ?) LIMIT 1`).get(projectId, user.email, Date.now());
}

const userFor = (email: string): User => ({ email, owner: ownerEmails().includes(email) });
const snip = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 200);

function reviewersWithAccess(assetId: string): string[] {
  return (
    db
      .prepare(
        `SELECT DISTINCT r.email FROM share_assets sa JOIN shares s ON s.id = sa.share_id JOIN share_reviewers r ON r.share_id = s.id
         WHERE sa.asset_id = ? AND s.enabled = 1 AND (s.expires_at IS NULL OR s.expires_at > ?)`
      )
      .all(assetId, Date.now()) as { email: string }[]
  ).map((r) => r.email);
}

type Event =
  | { assetId: string; type: "comment"; actor: string; commentId: string; text: string; mentions?: string[]; internal?: boolean }
  | { assetId: string; type: "reply"; actor: string; commentId: string; parentId: string; text: string; mentions?: string[]; internal?: boolean }
  | { assetId: string; type: "resolved" | "reopened"; actor: string; commentId: string; author: string; text: string }
  | { assetId: string; type: "approval_request"; actor: string; to: string }
  | { assetId: string; type: "asset_added"; actor: string; to: string[] }
  | { assetId: string; type: "status"; actor: string; from: string; to: string }
  | { assetId: string; type: "version"; actor: string; from: number; to: number; resetFrom: string | null };

const canNotify = (email: string, assetId: string) => ownerEmails().includes(email) || reviewersWithAccess(assetId).includes(email);

// Fan an event out to the people who should hear about it. Callers wrap this in try/catch:
// a notification problem must never fail the user's actual action.
export function recordEvent(ev: Event) {
  emit(ev as Parameters<typeof emit>[0]); // Slack / webhooks (team-only comments are filtered out inside)
  if (ev.type === "asset_added") {
    // a new file in something shared with them: the people it is shared with, not the person who added it
    const ins = db.prepare("INSERT INTO notifications (recipient, asset_id, type, actor, created_at) VALUES (?,?,?,?,?)");
    for (const e of new Set(ev.to.map((x) => x.toLowerCase()))) if (e !== ev.actor && canNotify(e, ev.assetId)) ins.run(e, ev.assetId, "asset_added", ev.actor, Date.now());
    return;
  }
  if (ev.type === "approval_request") {
    // goes to the one person asked, whatever their email setting (that only governs email)
    if (ev.to !== ev.actor && canNotify(ev.to, ev.assetId)) db.prepare("INSERT INTO notifications (recipient, asset_id, type, actor, created_at) VALUES (?,?,?,?,?)").run(ev.to, ev.assetId, "approval_request", ev.actor, Date.now());
    return;
  }
  const to = new Set([...ownerEmails(), ...reviewersWithAccess(ev.assetId)]);
  to.delete(ev.actor);
  // an internal comment is for the team alone: clients never hear about it
  if ((ev.type === "comment" || ev.type === "reply") && ev.internal) { const team = new Set(ownerEmails()); for (const e of [...to]) if (!team.has(e)) to.delete(e); }

  if (ev.type === "reply") {
    // replies go to the thread's participants and owners, not to every reviewer on the share
    const people = new Set(ownerEmails());
    const authors = db.prepare("SELECT author FROM comments WHERE id = ? OR parent_id = ?").all(ev.parentId, ev.parentId) as { author: string }[];
    for (const a of authors) people.add(a.author.toLowerCase());
    for (const e of [...to]) if (!people.has(e)) to.delete(e);
  }

  if (ev.type === "resolved" || ev.type === "reopened") {
    // the person whose comment it is, and the owners; other reviewers don't need to hear about housekeeping
    const people = new Set([...ownerEmails(), ev.author.toLowerCase()]);
    for (const e of [...to]) if (!people.has(e)) to.delete(e);
    for (const e of people) if (e !== ev.actor && !to.has(e) && canNotify(e, ev.assetId)) to.add(e);
  }

  const ins = db.prepare("INSERT INTO notifications (recipient, asset_id, type, actor, comment_id, snippet, detail, created_at) VALUES (?,?,?,?,?,?,?,?)");
  // People tagged in a comment hear about it as a mention, instead of the ordinary "new comment" line.
  if ((ev.type === "comment" || ev.type === "reply") && ev.mentions?.length) {
    for (const m of new Set(ev.mentions.map((e) => e.toLowerCase()))) {
      to.delete(m);
      if (m === ev.actor || !canNotify(m, ev.assetId)) continue;
      ins.run(m, ev.assetId, "mention", ev.actor, ev.commentId, snip(ev.text), null, Date.now());
    }
  }
  for (const r of to) {
    if (ev.type === "version") ins.run(r, ev.assetId, "version", ev.actor, null, null, JSON.stringify({ from: ev.from, to: ev.to, reset: ev.resetFrom }), Date.now());
    else if (ev.type === "status") ins.run(r, ev.assetId, "status", ev.actor, null, null, `${STATUS_LABEL[ev.from] ?? ev.from} → ${STATUS_LABEL[ev.to] ?? ev.to}`, Date.now());
    else ins.run(r, ev.assetId, ev.type, ev.actor, ev.commentId, snip(ev.text), null, Date.now());
  }
}

// ---- links ----------------------------------------------------------------------------------
export function baseUrl(): string | null {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  return process.env.NODE_ENV !== "production" ? `http://localhost:${process.env.PORT ?? 3000}` : null;
}

function secret(): Buffer {
  const row = db.prepare("SELECT value FROM secrets WHERE name = 'notify'").get() as { value: string } | undefined;
  if (row) return Buffer.from(row.value, "hex");
  const v = crypto.randomBytes(32).toString("hex");
  db.prepare("INSERT OR IGNORE INTO secrets (name, value) VALUES ('notify', ?)").run(v);
  return Buffer.from((db.prepare("SELECT value FROM secrets WHERE name = 'notify'").get() as { value: string }).value, "hex");
}
const mac = (email: string) => crypto.createHmac("sha256", secret()).update(`unsubscribe:${email}`).digest("base64url");

export const unsubscribeToken = (email: string) => `${Buffer.from(email).toString("base64url")}.${mac(email)}`;

export function verifyUnsubscribeToken(token: unknown): string | null {
  if (typeof token !== "string" || token.length > 400) return null;
  const [enc, sig] = token.split(".");
  if (!enc || !sig) return null;
  const email = Buffer.from(enc, "base64url").toString();
  const want = Buffer.from(mac(email)), got = Buffer.from(sig);
  return want.length === got.length && crypto.timingSafeEqual(want, got) ? email : null;
}

// ---- digest delivery ------------------------------------------------------------------------
let running = false;

// Several processes may share the database (rolling deploys, a worker plus the cron endpoint). A row is
// claimed before it is emailed, atomically, so no two processes ever send the same notification.
// A claim that is never completed (crash mid-send) expires and the row is retried: delivery is
// at-least-once, never silently lost.
const CLAIM_STALE_MS = 5 * 60_000;
function claim(ids: number[], now: number): Set<number> {
  if (!ids.length) return new Set();
  const ph = ids.map(() => "?").join(",");
  db.prepare(`UPDATE notifications SET claimed_at = ?, claimed_by = ? WHERE id IN (${ph}) AND sent_at IS NULL AND (claimed_at IS NULL OR claimed_at < ?)`).run(now, INSTANCE_ID, ...ids, now - CLAIM_STALE_MS);
  const mine = db.prepare(`SELECT id FROM notifications WHERE id IN (${ph}) AND claimed_by = ? AND claimed_at = ? AND sent_at IS NULL`).all(...ids, INSTANCE_ID, now) as { id: number }[];
  return new Set(mine.map((r) => r.id));
}
const unclaim = (ids: number[]) => ids.length && db.prepare(`UPDATE notifications SET claimed_at = NULL, claimed_by = NULL WHERE id IN (${ids.map(() => "?").join(",")})`).run(...ids);

const commentExists = (id: string) => !!db.prepare("SELECT 1 FROM comments WHERE id = ?").get(id);
const mark = (ids: number[], outcome: string) =>
  ids.length && db.prepare(`UPDATE notifications SET sent_at = ?, outcome = ? WHERE id IN (${ids.map(() => "?").join(",")})`).run(Date.now(), outcome, ...ids);

type VersionDetail = { from: number; to: number; reset: string | null };
function versionDetail(i: Row): VersionDetail | null {
  try {
    const d = JSON.parse(i.detail ?? "");
    return Number.isInteger(d.from) && Number.isInteger(d.to) ? { from: d.from, to: d.to, reset: typeof d.reset === "string" ? d.reset : null } : null;
  } catch {
    return null;
  }
}

// ---- onboarding and project-dashboard alerts (recorded in lib/alerts.ts) ----------------------------------------
const clientName = (id: string | null) => (id ? (db.prepare("SELECT name FROM clients WHERE id = ?").get(id) as { name: string } | undefined)?.name : undefined) ?? "a client";

export function describeAlert(i: Row): string {
  if (i.type === "onboarding_step") return `${i.actor} (${clientName(i.client_id)}) completed the onboarding step "${i.snippet}"`;
  if (i.type === "onboarding_complete") return `${i.actor} finished the last onboarding step for ${clientName(i.client_id)}. Everything they needed to fill in is done`;
  if (i.type === "onboarding_stalled") {
    let d: { left?: number; days?: number } = {};
    try { d = JSON.parse(i.detail ?? "{}"); } catch {}
    return `${clientName(i.client_id)} has ${d.left ?? "some"} onboarding ${d.left === 1 ? "step" : "steps"} left and nothing has happened for ${d.days ?? "several"} days. Worth a nudge`;
  }
  if (i.type === "deliverable_ready") return `"${i.snippet}" is ready for your review`;
  return `${i.actor} approved "${i.snippet}"`; // deliverable_approved
}

function alertSubject(i: Row, name: string): string {
  if (i.type === "onboarding_step") return `${i.actor} completed "${i.snippet}" for ${name}`;
  if (i.type === "onboarding_complete") return `${name} finished onboarding`;
  if (i.type === "onboarding_stalled") return `${name} hasn't finished onboarding`;
  if (i.type === "deliverable_ready") return `"${i.snippet}" is ready for your review`;
  return `${i.actor} approved "${i.snippet}"`;
}

// where an email's group of updates opens: review files, a project dashboard, or a client's onboarding
const openUrl = (key: string, base: string) =>
  key.startsWith("project:") ? `${base}/project/${key.slice(8)}`
  : key.startsWith("dash:") ? `${base}/projects/${key.slice(5)}`
  : key.startsWith("client:") ? `${base}/client/${key.slice(7)}/settings#onboarding`
  : `${base}/asset/${key}`;

function describe(i: Row): string {
  if (isAlert(i.type)) return describeAlert(i);
  if (i.type === "version") {
    const d = versionDetail(i);
    if (!d) return `${i.actor} uploaded a new version`;
    return `${i.actor} uploaded v${d.to}${d.reset ? ` (status reset from ${STATUS_LABEL[d.reset] ?? d.reset} to ${STATUS_LABEL.needs_review})` : ""}`;
  }
  if (i.type === "status") return `${i.actor} changed the status: ${i.detail}`;
  if (i.type === "asset_added") return `${i.actor} added a new file`;
  if (i.type === "approval_request") return `${i.actor} asked you to review and approve this`;
  if (i.type === "mention") return `${i.actor} mentioned you: "${i.snippet}"`;
  if (i.type === "resolved" || i.type === "reopened") {
    const c = i.comment_id ? (db.prepare("SELECT v.number AS n, c.author AS author FROM comments c JOIN versions v ON v.id = c.version_id WHERE c.id = ?").get(i.comment_id) as { n: number; author: string } | undefined) : undefined;
    return `${i.actor} ${i.type} ${c ? `${c.author === i.recipient ? "your" : `${c.author}'s`} comment on v${c.n}` : "a comment"}: "${i.snippet}"`;
  }
  const v = i.comment_id
    ? (db.prepare("SELECT v.number AS n, c.page AS page, (SELECT c2.page FROM comments c2 WHERE c2.id = c.parent_id) AS parent_page FROM comments c JOIN versions v ON v.id = c.version_id WHERE c.id = ?").get(i.comment_id) as { n: number; page: number | null; parent_page: number | null } | undefined)
    : undefined;
  // PDF comments say which page; a reply carries its thread's page
  const page = v ? (v.page ?? v.parent_page) : null;
  return `${i.actor} ${i.type === "reply" ? "replied" : "commented"}${v ? ` on v${v.n}` : ""}${page != null ? ` (page ${page})` : ""}: "${i.snippet}"`;
}

function compose(recipient: string, raw: Row[], base: string) {
  const items = raw.map((i) => ({ ...i, actor: displayName(i.actor) })); // names, not addresses, in what people read
  const keyOf = (i: Row) => i.asset_id ?? (i.client_id ? `client:${i.client_id}` : isAlert(i.type) ? `dash:${i.project_id}` : `project:${i.project_id}`);
  const nameOf = (i: Row): string => ((i.asset_id
    ? db.prepare("SELECT name FROM assets WHERE id = ?").get(i.asset_id)
    : i.client_id ? db.prepare("SELECT name FROM clients WHERE id = ?").get(i.client_id)
    : db.prepare("SELECT name FROM projects WHERE id = ?").get(i.project_id)) as { name: string } | undefined)?.name ?? "(removed)";
  const names = new Map<string, string>(); // asset (or "project:<id>", "dash:<id>", "client:<id>") -> name, in order of first appearance
  for (const i of items) if (!names.has(keyOf(i))) names.set(keyOf(i), nameOf(i));
  const shown = items.slice(0, MAX_ITEMS);
  const lines: string[] = [`${items.length} new ${items.length === 1 ? "update" : "updates"} since your last email.`, ""];
  for (const [id, name] of names) {
    const mine = shown.filter((i) => keyOf(i) === id);
    if (!mine.length) continue;
    lines.push(name);
    for (const i of mine) lines.push(`  • ${describe(i)}`);
    // One compare link per asset spanning every version uploaded in this batch (e.g. v1 -> v3).
    const spans = mine.map(versionDetail).filter((d): d is VersionDetail => d !== null);
    if (spans.length) {
      const a = Math.min(...spans.map((d) => d.from)), b = Math.max(...spans.map((d) => d.to));
      const open = (db.prepare(`SELECT COUNT(*) AS n FROM comments c JOIN versions v ON v.id = c.version_id WHERE v.asset_id = ? AND v.number = ? AND c.parent_id IS NULL AND c.completed = 0 ${ownerEmails().includes(recipient) ? "" : "AND c.internal = 0"}`).get(id, a) as { n: number }).n;
      const pg = db.prepare("SELECT number, pages FROM versions WHERE asset_id = ? AND number IN (?, ?)").all(id, a, b) as { number: number; pages: number | null }[];
      const pa = pg.find((x) => x.number === a)?.pages, pb = pg.find((x) => x.number === b)?.pages;
      const notes = [
        pa != null && pb != null && pa !== pb ? `${pa} → ${pb} pages` : "",
        open ? `${open} open ${open === 1 ? "comment" : "comments"} on v${a} to check` : "",
      ].filter(Boolean);
      lines.push(`  Compare v${a} → v${b}${notes.length ? ` (${notes.join("; ")})` : ""}: ${base}/asset/${id}?view=side&a=${a}&b=${b}`);
    }
    lines.push(`  Open: ${openUrl(id, base)}`, "");
  }
  if (items.length > shown.length) lines.push(`…and ${items.length - shown.length} more.`, "");
  const unsub = `${base}/unsubscribe?token=${unsubscribeToken(recipient)}`;
  lines.push(`Change how often you get these, or turn them off: ${base}/settings`, `Unsubscribe in one click: ${unsub}`);

  const first = names.values().next().value as string;
  const one = items[0], oneV = one.type === "version" ? versionDetail(one) : null;
  const subject = items.length === 1 && isAlert(one.type) ? alertSubject(one, first) : items.length === 1
    ? one.type === "version" ? `${one.actor} uploaded ${oneV ? `v${oneV.to}` : "a new version"} of "${first}"`
      : `${one.actor} ${one.type === "status" ? "changed the status of" : one.type === "mention" ? "mentioned you on" : one.type === "approval_request" ? "asked for your approval on" : one.type === "asset_added" ? "added" : one.type === "resolved" ? "resolved a comment on" : one.type === "reopened" ? "reopened a comment on" : one.type === "reply" ? "replied on" : "commented on"} "${first}"`
    : names.size === 1 ? `${items.length} updates on "${first}"` : `${items.length} updates on "${first}" and ${names.size - 1} more`;
  const only = names.size === 1 ? [...names.keys()][0] : null;
  const cta = only && !only.startsWith("project:") ? { label: only.startsWith("dash:") ? "Open dashboard" : only.startsWith("client:") ? "Open client" : "View and reply", url: openUrl(only, base) } : undefined;
  return { subject, text: lines.join("\n"), cta, unsubscribeUrl: `${base}/api/unsubscribe?token=${unsubscribeToken(recipient)}` };
}

export async function processDigests(now = Date.now()) {
  if (running) return { busy: true, sent: 0, discarded: 0, failed: 0 };
  running = true;
  const result = { busy: false, sent: 0, discarded: 0, failed: 0 };
  try {
    const base = baseUrl();
    if (!base) { log.error("APP_URL must be set in production to send notification emails"); return result; }
    // rows another process is in the middle of sending are not ours to look at
    const pending = db.prepare("SELECT * FROM notifications WHERE sent_at IS NULL AND (claimed_at IS NULL OR claimed_at < ?) ORDER BY created_at, id").all(Date.now() - CLAIM_STALE_MS) as Row[];
    const byRecipient = new Map<string, Row[]>();
    for (const r of pending) byRecipient.set(r.recipient, [...(byRecipient.get(r.recipient) ?? []), r]);

    for (const [recipient, items] of byRecipient) {
      const freq = getFrequency(recipient);
      if (freq === "off") { mark(items.map((i) => i.id), "discarded"); result.discarded += items.length; continue; }
      // still collecting this recipient's batch, unless someone tagged them: that is a direct request, so it goes out at the next tick
      if (now - items[0].created_at < WINDOW_MS[freq] && !items.some((i) => i.type === "mention" || i.type === "approval_request")) continue;

      // Access may have changed since the event: drop anything they can no longer see.
      const user = userFor(recipient);
      const live = items.filter((i) => (isAlert(i.type) ? alertStillRelevant(recipient, user.owner, i) : i.asset_id ? canAccessAsset(user, i.asset_id) : canSeeProject(user, i.project_id!)) && (i.comment_id === null || commentExists(i.comment_id)));
      const dead = items.filter((i) => !live.includes(i));
      mark(dead.map((i) => i.id), "discarded"); result.discarded += dead.length;
      if (!live.length) continue;

      const claimed = claim(live.map((i) => i.id), Date.now());
      const batch = live.filter((i) => claimed.has(i.id));
      if (!batch.length) continue; // another process got there first

      try {
        const m = compose(recipient, batch, base);
        await sendMail(recipient, m.subject, m.text, { unsubscribeUrl: m.unsubscribeUrl, cta: m.cta });
        mark(batch.map((i) => i.id), "sent"); result.sent += batch.length;
      } catch (e) {
        log.error("digest mail failed", { recipient }, e);
        const ids = batch.map((i) => i.id);
        db.prepare(`UPDATE notifications SET attempts = attempts + 1 WHERE id IN (${ids.map(() => "?").join(",")})`).run(...ids);
        const giveUp = batch.filter((i) => i.attempts + 1 >= MAX_ATTEMPTS).map((i) => i.id);
        mark(giveUp, "failed"); result.failed += giveUp.length;
        unclaim(ids); // free the rest for the next run's retry
      }
    }
    return result;
  } finally {
    running = false;
  }
}

// ---- in-app inbox (the bell) ---------------------------------------------------------------------
// Every event recorded for a person is also an item in their inbox, whether or not they get email about it.
export type InboxItem = { id: number; text: string; detail: string | null; assetName: string; actorName: string; actorAvatar: string | null; href: string; at: number; read: boolean };

export function inbox(user: User, limit = 30): { unread: number; items: InboxItem[] } {
  const since = Date.now() - 60 * 24 * 3600_000;
  const rows = db.prepare("SELECT * FROM notifications WHERE recipient = ? AND created_at > ? AND (asset_id IS NOT NULL OR type IN ('onboarding_step','onboarding_complete','onboarding_stalled','deliverable_ready','deliverable_approved')) ORDER BY created_at DESC, id DESC LIMIT 200").all(user.email, since) as (Row & { read_at: number | null })[];
  const items: InboxItem[] = [];
  let unread = 0;
  for (const r of rows) {
    if (!r.asset_id) { // onboarding and project alerts: no file behind them
      if (!r.read_at) unread++;
      if (items.length >= limit) continue;
      const where = r.client_id ? clientName(r.client_id) : "";
      const href = r.client_id ? `/client/${r.client_id}/settings#onboarding` : r.project_id ? `/projects/${r.project_id}` : "/";
      const u = db.prepare("SELECT name, id, avatar FROM users WHERE email = ?").get(r.actor) as { name: string | null; id: string; avatar: string | null } | undefined;
      const actorName = u?.name?.trim() || personName(r.actor);
      items.push({ id: r.id, assetName: where, actorName, actorAvatar: u ? avatarUrl(u.id, u.avatar) : null, text: describeAlert(r), detail: null, href, at: r.created_at, read: !!r.read_at });
      continue;
    }
    if (!canAccessAsset(user, r.asset_id!)) continue; // access may have changed since
    if (!r.read_at) unread++;
    if (items.length >= limit) continue;
    const a = db.prepare("SELECT name FROM assets WHERE id = ?").get(r.asset_id) as { name: string } | undefined;
    if (!a) continue;
    const u = db.prepare("SELECT name, id, avatar FROM users WHERE email = ?").get(r.actor) as { name: string | null; id: string; avatar: string | null } | undefined;
    const actorName = u?.name?.trim() || personName(r.actor);
    const d = r.type === "version" ? versionDetail(r) : null;
    items.push({
      id: r.id, assetName: a.name, actorName, actorAvatar: u ? avatarUrl(u.id, u.avatar) : null,
      text: describe({ ...r, actor: actorName }).slice(actorName.length + 1), detail: null,
      href: d ? `/asset/${r.asset_id}?view=side&a=${d.from}&b=${d.to}` : `/asset/${r.asset_id}`,
      at: r.created_at, read: !!r.read_at,
    });
  }
  return { unread, items };
}

export function markRead(email: string, ids: number[] | "all") {
  if (ids === "all") db.prepare("UPDATE notifications SET read_at = ? WHERE recipient = ? AND read_at IS NULL").run(Date.now(), email);
  else if (ids.length) db.prepare(`UPDATE notifications SET read_at = ? WHERE recipient = ? AND read_at IS NULL AND id IN (${ids.map(() => "?").join(",")})`).run(Date.now(), email, ...ids);
}
