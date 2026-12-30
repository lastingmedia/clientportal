import { db } from "./db";
import { sendMail } from "./mail";
import { log } from "./log";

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
