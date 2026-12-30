import { randomUUID } from "node:crypto";
import { App, LogLevel } from "@slack/bolt";
import { WebClient } from "@slack/web-api";
import { db } from "./db";
import { getSetting, setSetting } from "./settings";
import { log } from "./log";
import { emailClientsOfReply } from "./chat-email";

// The Slack app: each client gets a private channel. Portal chat goes to that channel, and replies typed there come back
// into the client's portal chat. Socket Mode: the server opens the connection to Slack, so no public address is needed.
// Tokens live in the settings table (never sent back to the browser, never logged).

const g = globalThis as unknown as { __slackApp?: App | null; __slackBusy?: Promise<unknown> };

export const slackConfigured = () => !!getSetting("slack_bot_token") && !!getSetting("slack_app_token");
const botClient = () => { const t = getSetting("slack_bot_token"); return t ? new WebClient(t) : null; };

const slug = (name: string) => name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "client";
const clean = (s: string) => s.replace(/\r\n/g, "\n").trim().slice(0, 2000);
const errCode = (e: unknown) => String((e as { data?: { error?: string } })?.data?.error ?? (e as Error)?.message ?? "error");

// Checks the two tokens and returns the workspace name.
export async function checkSlackTokens(botToken: string): Promise<{ ok: true; team: string } | { ok: false; error: string }> {
  try {
    const r = await new WebClient(botToken).auth.test();
    return { ok: true, team: String(r.team ?? "your workspace") };
  } catch (e) {
    return { ok: false, error: errCode(e) === "invalid_auth" ? "Slack didn't accept that bot token." : `Slack said: ${errCode(e)}` };
  }
}

// Saves the tokens, then restarts the connection with them. Clearing them stops it.
export async function saveSlackTokens(botToken: string | null, appToken: string | null): Promise<void> {
  setSetting("slack_bot_token", botToken);
  setSetting("slack_app_token", appToken);
  await startSlack();
}

// Opens the Socket Mode connection (once; a restart closes the old one first). Called at startup and after a token change.
export function startSlack(): Promise<void> {
  const run = async () => {
    await stopSlack();
    if (!slackConfigured()) return;
    const app = new App({
      token: getSetting("slack_bot_token") ?? undefined,
      appToken: getSetting("slack_app_token") ?? undefined,
      socketMode: true,
      logLevel: LogLevel.WARN,
    });
    app.error(async (e) => log.error("Slack app error", errCode(e)));
    app.message(async ({ message }) => {
      const m = message as { channel?: string; user?: string; text?: string; ts?: string; thread_ts?: string; subtype?: string; bot_id?: string };
      // Only a person's new message in a client channel. Our own posts carry bot_id, and edits and joins carry a subtype.
      if (m.subtype || m.bot_id || !m.user || !m.text || !m.channel || !m.ts) return;
      const c = db.prepare("SELECT id FROM clients WHERE slack_channel_id = ? AND internal = 0").get(m.channel) as { id: string } | undefined;
      if (!c) return;
      const text = clean(m.text);
      if (!text) return;
      // A reply inside a conversation's thread goes to that conversation. Anything else goes to the conversation the client last wrote in.
      let convId: string | null | undefined;
      if (m.thread_ts && m.thread_ts !== m.ts) {
        const t = db.prepare("SELECT conversation_id AS id FROM client_slack_threads WHERE client_id = ? AND thread_ts = ?").get(c.id, m.thread_ts) as { id: string } | undefined;
        if (t) convId = t.id === "general" ? null : t.id;
      }
      if (convId === undefined) {
        const last = db.prepare("SELECT conversation_id AS c FROM client_messages WHERE client_id = ? AND from_team = 0 ORDER BY created_at DESC LIMIT 1").get(c.id) as { c: string | null } | undefined;
        convId = last?.c ?? null;
      }
      const wasUnseen = (db.prepare("SELECT COUNT(*) AS n FROM client_messages WHERE client_id = ? AND from_team = 1 AND seen_by_client = 0").get(c.id) as { n: number }).n > 0;
      const added = db.prepare(`INSERT OR IGNORE INTO client_messages (id, client_id, author_email, body, created_at, from_team, seen_by_team, seen_by_client, slack_ts, conversation_id)
        VALUES (?, ?, ?, ?, ?, 1, 1, 0, ?, ?)`).run(randomUUID(), c.id, `slack:${m.user}`, text, Math.round(Number(m.ts) * 1000), `${m.channel}:${m.ts}`, convId);
      if (added.changes > 0 && !wasUnseen) void emailClientsOfReply(c.id); // same rule as a reply typed in the portal
    });
    await app.start();
    g.__slackApp = app;
    log.info("Slack app connected (Socket Mode)");
  };
  const next = (g.__slackBusy ?? Promise.resolve()).then(run, run);
  g.__slackBusy = next.catch(() => {});
  return next;
}

export async function stopSlack(): Promise<void> {
  const app = g.__slackApp;
  g.__slackApp = null;
  if (app) await app.stop().catch(() => {});
}

// Creates the client's private channel, names it, and says what it is for. The bot is its member, so it can read and post.
export async function createClientChannel(clientId: string): Promise<{ ok: true; name: string } | { ok: false; error: string; status: number }> {
  const slack = botClient();
  if (!slack || !slackConfigured()) return { ok: false, error: "Connect the Slack app first (Settings > Integrations).", status: 400 };
  const c = db.prepare("SELECT name, slack_channel_id FROM clients WHERE id = ? AND internal = 0").get(clientId) as { name: string; slack_channel_id: string | null } | undefined;
  if (!c) return { ok: false, error: "not found", status: 404 };
  if (c.slack_channel_id) return { ok: false, error: "This client already has a Slack channel.", status: 409 };
  const base = `client-${slug(c.name)}`;
  let created: { id?: string; name?: string } | undefined;
  try {
    for (const name of [base, `${base}-${clientId.slice(0, 4).toLowerCase()}`]) {
      try { created = (await slack.conversations.create({ name, is_private: true })).channel; break; }
      catch (e) { if (errCode(e) !== "name_taken") throw e; }
    }
  } catch (e) {
    log.error("Slack channel could not be created", errCode(e));
    return { ok: false, error: `Slack said: ${errCode(e)}`, status: 502 };
  }
  if (!created?.id) return { ok: false, error: "Slack didn't return a channel.", status: 502 };
  db.prepare("UPDATE clients SET slack_channel_id = ?, slack_channel_name = ? WHERE id = ?").run(created.id, created.name ?? base, clientId);
  await slack.chat.postMessage({ channel: created.id, text: `This is the ${c.name} channel for messages with Lasting Media. Messages written in the client portal appear here, and replies here appear in the portal.` }).catch(() => {});
  return { ok: true, name: created.name ?? base };
}

// The channels the app can see, for linking a client to a channel that already exists. Slack lists a private channel
// only when the app is a member of it, so a channel shows here once the app has been invited.
export async function listSlackChannels(): Promise<{ ok: true; channels: { id: string; name: string; member: boolean; linkedTo: string | null }[] } | { ok: false; error: string; status: number }> {
  const slack = botClient();
  if (!slack || !slackConfigured()) return { ok: false, error: "Connect the Slack app first (Settings > Integrations).", status: 400 };
  const linked = new Map((db.prepare("SELECT slack_channel_id AS id, name FROM clients WHERE slack_channel_id IS NOT NULL").all() as { id: string; name: string }[]).map((r) => [r.id, r.name]));
  const out: { id: string; name: string; member: boolean; linkedTo: string | null }[] = [];
  let cursor: string | undefined;
  try {
    do {
      const r = await slack.conversations.list({ types: "public_channel,private_channel", exclude_archived: true, limit: 200, cursor });
      for (const ch of r.channels ?? []) if (ch.id && ch.name) out.push({ id: ch.id, name: ch.name, member: !!ch.is_member, linkedTo: linked.get(ch.id) ?? null });
      cursor = r.response_metadata?.next_cursor || undefined;
    } while (cursor && out.length < 1000);
  } catch (e) {
    log.error("Slack channel list failed", e);
    return { ok: false, error: "Slack didn't return the channel list. Check that the app has the groups:read and channels:read permissions and was reinstalled.", status: 502 };
  }
  return { ok: true, channels: out.sort((a, b) => a.name.localeCompare(b.name)) };
}

// Links a client to a channel that already exists. The app must be a member of it, so it can post and read replies.
export async function linkClientChannel(clientId: string, channelId: string): Promise<{ ok: true; name: string } | { ok: false; error: string; status: number }> {
  const slack = botClient();
  if (!slack || !slackConfigured()) return { ok: false, error: "Connect the Slack app first (Settings > Integrations).", status: 400 };
  const c = db.prepare("SELECT slack_channel_id FROM clients WHERE id = ? AND internal = 0").get(clientId) as { slack_channel_id: string | null } | undefined;
  if (!c) return { ok: false, error: "not found", status: 404 };
  if (c.slack_channel_id) return { ok: false, error: "This client already has a Slack channel.", status: 409 };
  const other = db.prepare("SELECT name FROM clients WHERE slack_channel_id = ?").get(channelId) as { name: string } | undefined;
  if (other) return { ok: false, error: `That channel is already linked to ${other.name}.`, status: 409 };
  let info: { name?: string; is_member?: boolean } | undefined;
  try { info = (await slack.conversations.info({ channel: channelId })).channel as { name?: string; is_member?: boolean } | undefined; }
  catch (e) { log.error("Slack channel lookup failed", e); return { ok: false, error: "Slack couldn't find that channel. Check the ID.", status: 400 }; }
  if (!info?.name) return { ok: false, error: "Slack couldn't find that channel. Check the ID.", status: 400 };
  if (!info.is_member) return { ok: false, error: `Invite the app first: type /invite @Lasting Media Portal in #${info.name}.`, status: 400 };
  db.prepare("UPDATE clients SET slack_channel_id = ?, slack_channel_name = ? WHERE id = ?").run(channelId, info.name, clientId);
  return { ok: true, name: info.name };
}

// Each conversation is a thread in the client's channel. The parent line is posted the first time the conversation needs one.
// "general" is the General conversation's key.
export async function postToClientThread(clientId: string, convKey: string, title: string, text: string): Promise<boolean> {
  const row = db.prepare("SELECT slack_channel_id FROM clients WHERE id = ?").get(clientId) as { slack_channel_id: string | null } | undefined;
  const slack = botClient();
  if (!slack || !row?.slack_channel_id) return false;
  const channel = row.slack_channel_id;
  const find = () => db.prepare("SELECT thread_ts FROM client_slack_threads WHERE client_id = ? AND conversation_id = ?").get(clientId, convKey) as { thread_ts: string } | undefined;
  let thread = find();
  if (!thread) {
    const parent = await slack.chat.postMessage({ channel, text: clean(`Conversation: ${title}`), unfurl_links: false, unfurl_media: false });
    db.prepare("INSERT OR IGNORE INTO client_slack_threads (client_id, conversation_id, thread_ts) VALUES (?, ?, ?)").run(clientId, convKey, String(parent.ts));
    thread = find() ?? { thread_ts: String(parent.ts) };
  }
  await slack.chat.postMessage({ channel, thread_ts: thread.thread_ts, text: clean(text), unfurl_links: false, unfurl_media: false });
  return true;
}

// Posts a line to a client's channel. Returns false when the client has no channel (the caller can fall back to a webhook).
export async function postToClientChannel(clientId: string, text: string): Promise<boolean> {
  const row = db.prepare("SELECT slack_channel_id FROM clients WHERE id = ?").get(clientId) as { slack_channel_id: string | null } | undefined;
  const slack = botClient();
  if (!slack || !row?.slack_channel_id) return false;
  await slack.chat.postMessage({ channel: row.slack_channel_id, text: clean(text), unfurl_links: false, unfurl_media: false });
  return true;
}

export function channelOf(clientId: string): { connected: boolean; name: string | null; configured: boolean } {
  const row = db.prepare("SELECT slack_channel_id, slack_channel_name FROM clients WHERE id = ?").get(clientId) as { slack_channel_id: string | null; slack_channel_name: string | null } | undefined;
  return { connected: !!row?.slack_channel_id, name: row?.slack_channel_name ?? null, configured: slackConfigured() };
}
