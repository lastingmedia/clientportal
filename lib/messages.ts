import { randomUUID } from "node:crypto";
import { db } from "./db";
import type { User } from "./auth";
import { clientsOfPerson } from "./clients";
import { sendMail } from "./mail";
import { log } from "./log";
import { personName } from "./format";

// Where a client's messages go: the team's shared inbox.
export const TEAM_INBOX = "hello@lastingmedia.com";

// A client's message from their home page: kept on record, and emailed to the team inbox with the client as the reply-to.
export async function sendToTeam(user: User, clientId: string, body: string): Promise<{ ok: true } | { error: string; status: number }> {
  const text = body.replace(/\r\n/g, "\n").trim().slice(0, 2000);
  if (!text) return { error: "Write a message first.", status: 400 };
  const client = clientsOfPerson(user.email).find((c) => c.id === clientId);
  if (!client) return { error: "forbidden", status: 403 };
  db.prepare("INSERT INTO client_messages (id, client_id, author_email, body, created_at) VALUES (?, ?, ?, ?, ?)").run(randomUUID(), clientId, user.email, text, Date.now());
  const who = personName(user.email);
  const subject = `${client.name}: message from ${who}`;
  const note = `${who} (${user.email}) wrote from ${client.name}:\n\n${text}\n\nReply to this email to answer them.`;
  sendMail(TEAM_INBOX, subject, note, { replyTo: user.email }).catch((e) => log.error("client message email failed", e));
  return { ok: true };
}
