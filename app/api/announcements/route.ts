import { db } from "@/lib/db";
import { accountFor, isActiveAccount } from "@/lib/auth";
import { appBase, guard, json } from "@/lib/guard";
import { limited } from "@/lib/ratelimit";
import { sendMail } from "@/lib/mail";
import { issueLink } from "@/lib/users";
import { log } from "@/lib/log";

const MAX_RECIPIENTS = 300;

type Recipient = { email: string; clients: string[]; needsSetup: boolean };

// Everyone on the contact list of the chosen clients (or every active client), once per address, active client accounts only.
function recipients(clientIds: string[] | "all"): Recipient[] {
  const ids = clientIds === "all" ? null : clientIds;
  const rows = db.prepare(`SELECT m.email AS email, c.name AS clientName FROM client_members m JOIN clients c ON c.id = m.client_id
    WHERE c.internal = 0 AND c.archived = 0 ${ids ? `AND c.id IN (${ids.map(() => "?").join(",")})` : ""} ORDER BY m.email, c.name`).all(...(ids ?? [])) as { email: string; clientName: string }[];
  const byEmail = new Map<string, Recipient>();
  for (const r of rows) {
    const acct = accountFor(r.email);
    if (!isActiveAccount(r.email) || (acct && acct.role !== "client")) continue; // the team already sees everything; disabled accounts get nothing
    const hit = byEmail.get(r.email) ?? { email: r.email, clients: [], needsSetup: !acct?.password_hash };
    if (!hit.clients.includes(r.clientName)) hit.clients.push(r.clientName);
    byEmail.set(r.email, hit);
  }
  return [...byEmail.values()];
}

// Team sends an announcement to clients. A review (dryRun) counts who would get it; a send emails each person once.
// People who haven't set a password get a set-password link too, when setupLinks is on.
export async function POST(req: Request) {
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => ({}));

  const subject = typeof b.subject === "string" ? b.subject.trim() : "";
  const body = typeof b.body === "string" ? b.body.trim() : "";
  if (!subject || subject.length > 150) return json({ error: "Add a subject (up to 150 characters)." }, 400);
  if (!body || body.length > 5000) return json({ error: "Write a message (up to 5,000 characters)." }, 400);

  let audience: string[] | "all";
  if (b.audience === "all") audience = "all";
  else if (Array.isArray(b.clientIds) && b.clientIds.every((x: unknown) => typeof x === "string") && b.clientIds.length) audience = b.clientIds;
  else return json({ error: "Choose at least one client, or all clients." }, 400);

  const list = recipients(audience);
  const setupLinks = b.setupLinks !== false;
  if (b.dryRun) return json({ recipients: list.length, needsSetup: list.filter((r) => r.needsSetup).length, clients: [...new Set(list.flatMap((r) => r.clients))].sort() });

  if (!list.length) return json({ error: "No one is on the chosen clients' contact lists yet." }, 400);
  if (list.length > MAX_RECIPIENTS) return json({ error: `Send to at most ${MAX_RECIPIENTS} people at a time. Choose fewer clients.` }, 400);
  if (limited(`announce:${g.user.email}`, 10, 60 * 60_000)) return json({ error: "You've sent a few announcements just now. Try again later." }, 429);
  const base = appBase(req);
  if (!base) return json({ error: "The portal's address isn't set up, so emails can't link back to it." }, 500);

  let sent = 0;
  const failed: string[] = [];
  for (const r of list) {
    try {
      const link = setupLinks && r.needsSetup ? issueLink(base, r.email, "invite") : null;
      const text = `Hello,\n\n${body}\n\n${link ? `Set up your account (the link works once and expires in 7 days): ${link}\n\n` : ""}Sign in any time at ${base}/login with this email address.`;
      await sendMail(r.email, subject, text, { cta: link ? { label: "Set up your account", url: link } : { label: "Open the portal", url: `${base}/login` } });
      sent++;
    } catch (e) {
      log.error("announcement mail failed", e);
      failed.push(r.email);
    }
  }
  return json({ sent, failed: failed.length });
}
