import { randomUUID } from "node:crypto";
import { db } from "./db";
import { ownerEmails, type User } from "./auth";
import { clientsOfPerson } from "./clients";
import { sendMail } from "./mail";
import { log } from "./log";
import { personName } from "./format";

// A client's message from their home page: kept on record, and emailed to the team with the client as the reply-to.
export async function sendToTeam(user: User, clientId: string, body: string): Promise<{ ok: true } | { error: string; status: number }> {
  const text = body.replace(/\r\n/g, "\n").trim().slice(0, 2000);
  if (!text) return { error: "Write a message first.", status: 400 };
  const client = clientsOfPerson(user.email).find((c) => c.id === clientId);
  if (!client) return { error: "forbidden", status: 403 };
  db.prepare("INSERT INTO client_messages (id, client_id, author_email, body, created_at) VALUES (?, ?, ?, ?, ?)").run(randomUUID(), clientId, user.email, text, Date.now());
  const who = personName(user.email);
  const subject = `${client.name}: message from ${who}`;
  const note = `${who} (${user.email}) wrote from ${client.name}:\n\n${text}\n\nReply to this email to answer them.`;
  for (const to of [...new Set(ownerEmails())]) {
    sendMail(to, subject, note, { replyTo: user.email }).catch((e) => log.error("client message email failed", e));
  }
  return { ok: true };
}
