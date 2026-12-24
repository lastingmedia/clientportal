import path from "node:path";
import nodemailer, { type Transporter } from "nodemailer";
import type SMTPPool from "nodemailer/lib/smtp-pool";
import { db } from "./db";
import { getSetting, workspaceName } from "./settings";
import { plainText, renderEmail, type Cta } from "./mail-html";
import { smtpOptions } from "../scripts/smtp-options.mjs";

// development only: where unsent emails are kept so they can be read at /dev/mail. Created on first use, so a server that was already running needs no restart.
let devTable = false;
export function devMailTable() {
  if (devTable) return;
  db.exec("CREATE TABLE IF NOT EXISTS dev_mail (id INTEGER PRIMARY KEY AUTOINCREMENT, to_addr TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL, extra TEXT, created_at INTEGER NOT NULL)");
  devTable = true;
}

const clean = (s: string) => s.replace(/[\r\n]+/g, " ").slice(0, 200);

// The display name on outgoing mail follows the Site name set in Settings (if one is set); the address always
// comes from MAIL_FROM.
function fromHeader(nameOverride?: string): string {
  const base = process.env.MAIL_FROM ?? "Lasting Media Client Portal <no-reply@localhost>";
  const site = nameOverride || getSetting("workspace_name");
  if (!site) return base;
  const addr = /<([^>]+)>/.exec(base)?.[1] ?? base.trim();
  return `"${site.replace(/["\\\r\n<>]/g, "")}" <${addr}>`;
}

// The logo travels inside the email (an inline attachment), so every mail app shows it, including from a local server.
const LOGO_CID = "lasting-media-logo";
const logoAttachment = { filename: "lasting-media-logo.png", path: path.join(process.cwd(), "public/brand/lasting-media-black.png"), cid: LOGO_CID };

const g = globalThis as unknown as { __mailer?: { key: string; t: Transporter } };

function transport(): Transporter {
  const url = process.env.SMTP_URL!;
  if (g.__mailer?.key !== url) {
    g.__mailer?.t.close();
    g.__mailer = { key: url, t: nodemailer.createTransport({ url, ...smtpOptions(url) } as SMTPPool.Options) };
  }
  return g.__mailer.t;
}

// With SMTP_URL set, sends real mail. Otherwise (development only) prints the message to the console.
export async function sendMail(to: string, subject: string, text: string, opts: { unsubscribeUrl?: string; cta?: Cta; fromName?: string; replyTo?: string; attachments?: { filename: string; content: string; contentType: string }[] } = {}) {
  subject = clean(subject);
  if (!process.env.SMTP_URL) {
    if (process.env.NODE_ENV === "production") throw new Error("SMTP_URL is not configured");
    try { // keep it where it can be read in the app (/dev/mail); the newest 200 only
      devMailTable();
      db.prepare("INSERT INTO dev_mail (to_addr, subject, body, extra, created_at) VALUES (?, ?, ?, ?, ?)").run(to, subject, plainText(text), [opts.replyTo ? `Reply-to: ${opts.replyTo}` : "", opts.attachments?.length ? `Attachments: ${opts.attachments.map((a) => a.filename).join(", ")}` : ""].filter(Boolean).join("\n") || null, Date.now());
      db.prepare("DELETE FROM dev_mail WHERE id NOT IN (SELECT id FROM dev_mail ORDER BY id DESC LIMIT 200)").run();
    } catch {}
    console.log(`\n[mail] to=${to}\n[mail] subject=${subject}${opts.replyTo ? `\n[mail] reply-to=${opts.replyTo}` : ""}${opts.attachments?.length ? `\n[mail] attachments=${opts.attachments.map((a) => a.filename).join(",")}` : ""}\n${plainText(text)}\n`);
    return;
  }
  await transport().sendMail({
    from: fromHeader(opts.fromName),
    to, subject, text: plainText(text),
    ...(opts.replyTo ? { replyTo: opts.replyTo } : {}),
    attachments: [...(opts.attachments ?? []), logoAttachment],
    html: renderEmail(text, { brand: workspaceName() === "Workspace" ? "Lasting Media" : workspaceName(), logoUrl: `cid:${LOGO_CID}`, cta: opts.cta, unsubscribeUrl: opts.unsubscribeUrl }),
    // tell auto-responders (out-of-office, vacation replies) not to answer machine-generated mail
    headers: { "Auto-Submitted": "auto-generated", "X-Auto-Response-Suppress": "All" },
    // RFC 8058 one-click unsubscribe, so mail clients can offer a native button
    ...(opts.unsubscribeUrl ? { list: { unsubscribe: opts.unsubscribeUrl }, headers: { "Auto-Submitted": "auto-generated", "X-Auto-Response-Suppress": "All", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } } : {}),
  });
}
