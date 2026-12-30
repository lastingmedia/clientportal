import { randomUUID } from "node:crypto";
import { db } from "./db";
import type { User } from "./auth";
import { clientsOfPerson } from "./clients";
import { log } from "./log";
import { personName } from "./format";
import { officeOpen } from "./office-hours";
import { sendClientChat } from "./integrations";
import { getSetting } from "./settings";
import { postToClientChannel } from "./slack-app";

export type ChatMessage = { id: string; fromTeam: boolean; body: string; at: number; author: string };

const clean = (body: string) => body.replace(/\r\n/g, "\n").trim().slice(0, 2000);

// A client's message: kept in the conversation, shown to the team in the portal, and emailed to the team inbox.
export async function sendToTeam(user: User, clientId: string, body: string): Promise<{ ok: true; message: ChatMessage } | { error: string; status: number }> {
  const text = clean(body);
  if (!text) return { error: "Write a message first.", status: 400 };
  const client = clientsOfPerson(user.email).find((c) => c.id === clientId);
  if (!client) return { error: "forbidden", status: 403 };
  const id = randomUUID(), now = Date.now();
  db.prepare("INSERT INTO client_messages (id, client_id, author_email, body, created_at, from_team, seen_by_client) VALUES (?, ?, ?, ?, ?, 0, 1)").run(id, clientId, user.email, text, now);
  const who = personName(user.email);
  const c = db.prepare("SELECT name, slack_webhook FROM clients WHERE id = ?").get(clientId) as { name: string; slack_webhook: string | null } | undefined;
  // The client's own Slack channel when it has one; otherwise the webhook (client, then global)
  if (c) void postToClientChannel(clientId, `${who}: ${text}`).then((viaApp) => (viaApp ? null : sendClientChat(clientId, c.name, who, text, c.slack_webhook ?? getSetting("slack_webhook")))).catch((e) => log.error("client Slack delivery failed", e));
  return { ok: true, message: { id, fromTeam: false, body: text, at: now, author: who } };
}

// The team answers in the portal. The client is emailed a link, since they may not be signed in.
export async function postTeamReply(user: User, clientId: string, body: string): Promise<{ ok: true; message: ChatMessage } | { error: string; status: number }> {
  const text = clean(body);
  if (!text) return { error: "Write a reply first.", status: 400 };
  const c = db.prepare("SELECT name FROM clients WHERE id = ? AND internal = 0").get(clientId) as { name: string } | undefined;
  if (!c) return { error: "not found", status: 404 };
  const id = randomUUID(), now = Date.now();
  db.prepare("INSERT INTO client_messages (id, client_id, author_email, body, created_at, from_team, seen_by_team) VALUES (?, ?, ?, ?, ?, 1, 1)").run(id, clientId, user.email, text, now);
  void postToClientChannel(clientId, `Lasting Media: ${text}`).catch((e) => log.error("reply Slack delivery failed", e)); // the channel keeps the whole conversation
  return { ok: true, message: { id, fromTeam: true, body: text, at: now, author: "Lasting Media" } };
}

// The conversation with one client, oldest first. Reading it marks the other side's messages as seen.
export function conversation(clientId: string, side: "client" | "team", limit = 100): ChatMessage[] {
  const rows = db.prepare("SELECT id, from_team, body, created_at, author_email FROM client_messages WHERE client_id = ? ORDER BY created_at DESC LIMIT ?").all(clientId, limit) as
    { id: string; from_team: number; body: string; created_at: number; author_email: string }[];
  if (side === "team") db.prepare("UPDATE client_messages SET seen_by_team = 1 WHERE client_id = ? AND from_team = 0").run(clientId);
  else db.prepare("UPDATE client_messages SET seen_by_client = 1 WHERE client_id = ? AND from_team = 1").run(clientId);
  return rows.reverse().map((r) => ({ id: r.id, fromTeam: r.from_team === 1, body: r.body, at: r.created_at, author: r.from_team ? "Lasting Media" : personName(r.author_email) }));
}

// For the client's home: whether the team is in office hours, and the conversation.
export function chatFor(clientId: string, email: string) {
  return { open: officeOpen(), messages: conversation(clientId, "client") };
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
