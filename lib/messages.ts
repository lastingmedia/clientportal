import { randomUUID } from "node:crypto";
import { db } from "./db";
import type { User } from "./auth";
import { clientsOfPerson } from "./clients";
import { log } from "./log";
import { personName } from "./format";
import { officeOpen } from "./office-hours";
import { sendClientChat } from "./integrations";
import { getSetting } from "./settings";
import { postToClientThread } from "./slack-app";
import { sendMail } from "./mail";

export type ChatMessage = { id: string; fromTeam: boolean; body: string; at: number; author: string };
export type Conversation = { id: string; title: string; updatedAt: number; last: string | null; lastFromTeam: boolean };

// Messages with no conversation id belong to "General", which every client has.
export const GENERAL = "general";

const clean = (body: string) => body.replace(/\r\n/g, "\n").trim().slice(0, 2000);

// A client's message: kept in the conversation, shown to the team in the portal, and emailed to the team inbox.
export async function sendToTeam(user: User, clientId: string, body: string, conversationId?: string | null): Promise<{ ok: true; message: ChatMessage } | { error: string; status: number }> {
  const text = clean(body);
  if (!text) return { error: "Write a message first.", status: 400 };
  const client = clientsOfPerson(user.email).find((c) => c.id === clientId);
  if (!client) return { error: "forbidden", status: 403 };
  const convId = conversationId && conversationId !== GENERAL ? conversationId : null;
  const conv = convId ? (db.prepare("SELECT title FROM client_conversations WHERE id = ? AND client_id = ?").get(convId, clientId) as { title: string } | undefined) : undefined;
  if (convId && !conv) return { error: "not found", status: 404 };
  const id = randomUUID(), now = Date.now();
  db.prepare("INSERT INTO client_messages (id, client_id, author_email, body, created_at, from_team, seen_by_client, conversation_id) VALUES (?, ?, ?, ?, ?, 0, 1, ?)").run(id, clientId, user.email, text, now, convId);
  const who = user.name?.trim() || personName(user.email); // the contact name, falling back to the email
  const label = `${who} (${conv ? conv.title : "General"})`; // the channel shows which conversation a line belongs to
  const c = db.prepare("SELECT name, slack_webhook FROM clients WHERE id = ?").get(clientId) as { name: string; slack_webhook: string | null } | undefined;
  // The client's own Slack channel when it has one; otherwise the webhook (client, then global)
  if (c) void postToClientThread(clientId, convId ?? "general", conv?.title ?? "General", `${label}: ${text}`).then((viaApp) => (viaApp ? null : sendClientChat(clientId, c.name, label, text, c.slack_webhook ?? getSetting("slack_webhook")))).catch((e) => log.error("client Slack delivery failed", e));
  return { ok: true, message: { id, fromTeam: false, body: text, at: now, author: who } };
}

// The team answers in the portal. The client is emailed a link, since they may not be signed in.
export async function postTeamReply(user: User, clientId: string, body: string): Promise<{ ok: true; message: ChatMessage } | { error: string; status: number }> {
  const text = clean(body);
  if (!text) return { error: "Write a reply first.", status: 400 };
  const c = db.prepare("SELECT name FROM clients WHERE id = ? AND internal = 0").get(clientId) as { name: string } | undefined;
  if (!c) return { error: "not found", status: 404 };
  const id = randomUUID(), now = Date.now();
  // Only the first reply since the client last opened the chat sends an email, so they are not emailed for every message
  const wasUnseen = (db.prepare("SELECT COUNT(*) AS n FROM client_messages WHERE client_id = ? AND from_team = 1 AND seen_by_client = 0").get(clientId) as { n: number }).n > 0;
  // A team reply goes into the conversation the client last wrote in
  const last = db.prepare("SELECT conversation_id AS c FROM client_messages WHERE client_id = ? AND from_team = 0 ORDER BY created_at DESC LIMIT 1").get(clientId) as { c: string | null } | undefined;
  db.prepare("INSERT INTO client_messages (id, client_id, author_email, body, created_at, from_team, seen_by_team, conversation_id) VALUES (?, ?, ?, ?, ?, 1, 1, ?)").run(id, clientId, user.email, text, now, last?.c ?? null);
  const replyTitle = last?.c ? (db.prepare("SELECT title FROM client_conversations WHERE id = ?").get(last.c) as { title: string } | undefined)?.title ?? "General" : "General";
  void postToClientThread(clientId, last?.c ?? "general", replyTitle, `Lasting Media: ${text}`).catch((e) => log.error("reply Slack delivery failed", e)); // the reply goes in the conversation's Slack thread
  if (!wasUnseen) void emailClientsOfReply(clientId);
  return { ok: true, message: { id, fromTeam: true, body: text, at: now, author: "Lasting Media" } };
}

// The conversation with one client, oldest first. Reading it marks the other side's messages as seen.
export function conversation(clientId: string, side: "client" | "team", limit = 100, conversationId = GENERAL): ChatMessage[] {
  const scoped = side === "client";
  const where = !scoped ? "" : conversationId === GENERAL ? " AND m.conversation_id IS NULL" : " AND m.conversation_id = ?";
  const args: (string | number)[] = [clientId];
  if (scoped && conversationId !== GENERAL) args.push(conversationId);
  args.push(limit);
  const rows = db.prepare(`SELECT m.id, m.from_team, m.body, m.created_at, m.author_email, u.name AS author_name, cv.title AS conv_title
    FROM client_messages m LEFT JOIN users u ON u.email = m.author_email LEFT JOIN client_conversations cv ON cv.id = m.conversation_id
    WHERE m.client_id = ?${where} ORDER BY m.created_at DESC LIMIT ?`).all(...args) as
    { id: string; from_team: number; body: string; created_at: number; author_email: string; author_name: string | null; conv_title: string | null }[];
  if (side === "team") db.prepare("UPDATE client_messages SET seen_by_team = 1 WHERE client_id = ? AND from_team = 0").run(clientId);
  else db.prepare("UPDATE client_messages SET seen_by_client = 1 WHERE client_id = ? AND from_team = 1").run(clientId);
  return rows.reverse().map((r) => {
    const who = r.author_name?.trim() || personName(r.author_email);
    // The team's view is one list per client, so each client line says which conversation it is in
    const author = r.from_team ? "Lasting Media" : side === "team" && r.conv_title ? `${who} · ${r.conv_title}` : who;
    return { id: r.id, fromTeam: r.from_team === 1, body: r.body, at: r.created_at, author };
  });
}

// The client's conversations: General first, then their own, most recently active first, each with its latest message.
export function conversationsOf(clientId: string): Conversation[] {
  const rows = db.prepare(`SELECT cv.id, cv.title, MAX(COALESCE(m.created_at, cv.created_at)) AS updatedAt
    FROM client_conversations cv LEFT JOIN client_messages m ON m.conversation_id = cv.id
    WHERE cv.client_id = ? GROUP BY cv.id ORDER BY updatedAt DESC`).all(clientId) as { id: string; title: string; updatedAt: number }[];
  const general = db.prepare("SELECT MAX(created_at) AS t FROM client_messages WHERE client_id = ? AND conversation_id IS NULL").get(clientId) as { t: number | null };
  const lastOf = (convId: string | null) => db.prepare("SELECT body, from_team FROM client_messages WHERE client_id = ? AND conversation_id IS ? ORDER BY created_at DESC LIMIT 1")
    .get(clientId, convId) as { body: string; from_team: number } | undefined;
  const withLast = (id: string, title: string, updatedAt: number, convId: string | null): Conversation => {
    const l = lastOf(convId);
    return { id, title, updatedAt, last: l ? l.body.slice(0, 140) : null, lastFromTeam: l?.from_team === 1 };
  };
  return [withLast(GENERAL, "General", general.t ?? 0, null), ...rows.map((r) => withLast(r.id, r.title, r.updatedAt, r.id))];
}

// Messages whose text contains the search term, newest first, with the conversation each is in.
export function searchMessages(clientId: string, query: string): { id: string; body: string; at: number; fromTeam: boolean; conversationId: string; title: string }[] {
  const term = query.replace(/\s+/g, " ").trim().slice(0, 100);
  if (!term) return [];
  const like = `%${term.replace(/[!%_]/g, (c) => "!" + c)}%`;
  const rows = db.prepare(`SELECT m.id, m.body, m.created_at AS at, m.from_team AS fromTeam, m.conversation_id AS conversationId, cv.title AS title
    FROM client_messages m LEFT JOIN client_conversations cv ON cv.id = m.conversation_id
    WHERE m.client_id = ? AND m.body LIKE ? ESCAPE '!' ORDER BY m.created_at DESC LIMIT 30`).all(clientId, like) as
    { id: string; body: string; at: number; fromTeam: number; conversationId: string | null; title: string | null }[];
  return rows.map((r) => ({ id: r.id, body: r.body, at: r.at, fromTeam: r.fromTeam === 1, conversationId: r.conversationId ?? GENERAL, title: r.title ?? "General" }));
}

// Tells each person on the client that the team has replied. The email has a link only, never the message itself.
export async function emailClientsOfReply(clientId: string): Promise<void> {
  const base = (process.env.APP_URL ?? "").replace(/\/$/, "");
  const people = db.prepare("SELECT email FROM client_members WHERE client_id = ?").all(clientId) as { email: string }[];
  const link = `${base}/messages?client=${encodeURIComponent(clientId)}`;
  for (const { email } of people) {
    try {
      await sendMail(email, "Lasting Media has replied in your chat",
        `The Lasting Media team has replied in your chat. Sign in to read it:\n\n${link}`,
        { cta: { label: "Open your messages", url: link } });
    } catch (e) { log.error("reply email failed", e); }
  }
}

// How many team replies a person's clients have that they haven't opened yet (the Messages badge).
export function unseenForPerson(email: string): number {
  const ids = clientsOfPerson(email).map((c) => c.id);
  if (ids.length === 0) return 0;
  return (db.prepare(`SELECT COUNT(*) AS n FROM client_messages WHERE from_team = 1 AND seen_by_client = 0 AND client_id IN (${ids.map(() => "?").join(",")})`).get(...ids) as { n: number }).n;
}

// Starts a named conversation for a client's own people.
export function createConversation(user: User, clientId: string, title: string): { ok: true; conversation: Conversation } | { error: string; status: number } {
  const name = title.replace(/\s+/g, " ").trim().slice(0, 60);
  if (!name) return { error: "Give the conversation a name.", status: 400 };
  if (!clientsOfPerson(user.email).some((c) => c.id === clientId)) return { error: "forbidden", status: 403 };
  const id = randomUUID(), now = Date.now();
  db.prepare("INSERT INTO client_conversations (id, client_id, title, created_by, created_at) VALUES (?, ?, ?, ?, ?)").run(id, clientId, name, user.email, now);
  return { ok: true, conversation: { id, title: name, updatedAt: now, last: null, lastFromTeam: false } };
}

// For the client's home: whether the team is in office hours, and one conversation (General by default).
export function chatFor(clientId: string, email: string, conversationId = GENERAL) {
  return { open: officeOpen(), messages: conversation(clientId, "client", 100, conversationId), conversations: conversationsOf(clientId), active: conversationId };
}

// The team's inbox: every client with messages, the latest first, and how many are waiting for a reply.
export function teamInbox(): { clientId: string; clientName: string; last: string; lastAt: number; waiting: number }[] {
  const rows = db.prepare(`SELECT c.id AS clientId, c.name AS clientName,
      (SELECT body FROM client_messages m WHERE m.client_id = c.id ORDER BY created_at DESC LIMIT 1) AS last,
      (SELECT MAX(created_at) FROM client_messages m WHERE m.client_id = c.id) AS lastAt,
      (SELECT COUNT(*) FROM client_messages m WHERE m.client_id = c.id AND m.from_team = 0 AND m.seen_by_team = 0) AS waiting
    FROM clients c WHERE c.id IN (SELECT client_id FROM client_messages) AND c.internal = 0 ORDER BY lastAt DESC`).all() as
    { clientId: string; clientName: string; last: string; lastAt: number; waiting: number }[];
  return rows;
}

// How many client messages the team hasn't looked at yet (shown on the Messages item in the left menu).
export function unseenChats(): number {
  return (db.prepare("SELECT COUNT(*) AS n FROM client_messages WHERE from_team = 0 AND seen_by_team = 0").get() as { n: number }).n;
}

// A read-only activity slice for the shared portal feed. Unlike conversation(), this does not
// mark messages as seen; opening the chat is what acknowledges them.
export function recentMessages(user: User, limit = 30): { id: string; clientId: string; clientName: string; body: string; at: number; fromTeam: boolean }[] {
  const rows = (user.owner
    ? db.prepare(`SELECT m.id, m.client_id AS clientId, c.name AS clientName, m.body, m.created_at AS at, m.from_team AS fromTeam
                  FROM client_messages m JOIN clients c ON c.id = m.client_id WHERE c.internal = 0 ORDER BY m.created_at DESC LIMIT ?`).all(limit)
    : db.prepare(`SELECT m.id, m.client_id AS clientId, c.name AS clientName, m.body, m.created_at AS at, m.from_team AS fromTeam
                  FROM client_messages m JOIN clients c ON c.id = m.client_id
                  JOIN client_members cm ON cm.client_id = c.id
                  JOIN client_services cs ON cs.client_id = c.id AND cs.service = 'projects'
                  WHERE cm.email = ? AND c.internal = 0 AND c.archived = 0 ORDER BY m.created_at DESC LIMIT ?`).all(user.email, limit)) as
    { id: string; clientId: string; clientName: string; body: string; at: number; fromTeam: number }[];
  return rows.map((r) => ({ ...r, fromTeam: r.fromTeam === 1 }));
}
