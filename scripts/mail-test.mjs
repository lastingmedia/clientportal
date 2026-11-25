#!/usr/bin/env node
// Checks that outgoing mail actually works, against your real provider, before you rely on it.
//
//   npm run mail:test                      connect, negotiate TLS, authenticate (sends nothing)
//   npm run mail:test -- you@example.com   ...and send a real test message to that address
//
// Reads SMTP_URL and MAIL_FROM from the environment or .env.local, and uses the same connection
// settings as the app (scripts/smtp-options.mjs). Passwords are never printed.
import dns from "node:dns/promises";
import fs from "node:fs";
import path from "node:path";
import nodemailer from "nodemailer";
import { smtpOptions } from "./smtp-options.mjs";

for (const f of [".env.local", ".env"]) { // the app's env files; real environment variables win
  try {
    for (const line of fs.readFileSync(path.join(process.cwd(), f), "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
    }
  } catch {}
}

const to = process.argv.slice(2).find((a) => !a.startsWith("-"));
const url = process.env.SMTP_URL;
const from = process.env.MAIL_FROM;
const ok = (m) => console.log(`  ✓ ${m}`);
const bad = (m) => console.log(`  ✗ ${m}`);
const info = (m) => console.log(`  · ${m}`);
let failed = false;

if (!url) { console.error("SMTP_URL is not set (put it in .env.local or the environment)."); process.exit(2); }
let u;
try { u = new URL(url); } catch { console.error("SMTP_URL is not a valid URL, e.g. smtps://user:pass@smtp.example.com:465"); process.exit(2); }
const implicitTls = u.protocol === "smtps:";
const port = Number(u.port) || (implicitTls ? 465 : 587);
console.log("\nOutgoing mail check");
console.log(`  server   ${u.hostname}:${port}   ${implicitTls ? "implicit TLS (smtps)" : "STARTTLS (required in production)"}`);
console.log(`  login    ${u.username ? decodeURIComponent(u.username) + " / password ****" : "(none)"}`);
console.log(`  from     ${from ?? "(MAIL_FROM not set)"}`);
if (!from) { bad("MAIL_FROM is not set; production refuses to start without it"); failed = true; }

const HINTS = [
  [(e) => /ECONNREFUSED/.test(`${e.code} ${e.message}`), "Nothing is listening there. Check the host and port, and that your network may connect to it."],
  [(e) => /timeout|ETIMEDOUT/i.test(`${e.code} ${e.message}`), "No answer in 10 s. The port is probably blocked (many hosts block 25; use 587 or 465)."],
  [(e) => e.code === "EAUTH" || e.responseCode === 535, "Credentials rejected. Providers like Gmail, Outlook and SES need an app password or dedicated SMTP credentials, not your login password."],
  [(e) => /self.signed|certificate|CERT_|altnames|hostname/i.test(e.message), "The server's TLS certificate could not be verified. Fix the certificate or trust its CA (NODE_EXTRA_CA_CERTS). Verification is never switched off."],
  [(e) => /STARTTLS|Unexpected socket close|greeting/i.test(e.message), "TLS could not be negotiated. In production, plain SMTP is refused: use smtps:// on 465, or a server offering STARTTLS on 587."],
  [(e) => e.code === "EENVELOPE", "A sender or recipient was rejected. MAIL_FROM must be a verified sender or domain with your provider."],
  [(e) => /ENOTFOUND|EDNS|getaddrinfo/.test(`${e.code} ${e.message}`), "The hostname does not resolve. Check the spelling of the SMTP host."],
];
const explain = (e) => {
  bad(`${e.code ?? "error"}: ${e.message}`);
  const h = HINTS.find(([t]) => t(e));
  if (h) info(h[1]);
};

const transporter = nodemailer.createTransport({ url, ...smtpOptions(url, { ...process.env, NODE_ENV: "production" }) });

console.log("\n1. Connection, TLS and login");
try {
  await transporter.verify();
  ok("connected, encryption negotiated, authenticated");
} catch (e) { explain(e); failed = true; }

if (!failed && to) {
  console.log(`\n2. Sending a test message to ${to}`);
  try {
    const r = await transporter.sendMail({
      from, to, subject: "Review: SMTP test",
      text: `This is a test message from your Review installation.\nSent ${new Date().toISOString()}.\nIf you can read this, outgoing mail works.`,
      headers: { "Auto-Submitted": "auto-generated" },
    });
    ok(`accepted by the server: ${r.response}`);
    if (r.rejected?.length) { bad(`rejected recipients: ${r.rejected.join(", ")}`); failed = true; }
    info(`message id ${r.messageId}`);
    info("Accepted is not delivered: check the inbox (and spam) to confirm.");
  } catch (e) { explain(e); failed = true; }
} else if (!to && !failed) {
  console.log("\n2. Sending: skipped (pass an address to send a real test message)");
}

// Whether other mailers will trust mail "from" your domain. Informational: a missing record is a warning.
if (from) {
  const domain = (from.match(/@([^>\s]+)/) ?? [])[1];
  console.log(`\n3. Sender authentication for ${domain ?? "?"} (what decides inbox vs spam)`);
  // -> { records } when the lookup worked (possibly empty), or { error } when DNS itself could not answer
  const txt = (name) => Promise.race([dns.resolveTxt(name), new Promise((_, r) => setTimeout(() => r(Object.assign(new Error("timeout"), { code: "ETIMEOUT" })), 5000))])
    .then((rs) => ({ records: rs.map((r) => r.join("")) }), (e) => (e.code === "ENODATA" ? { records: [] } : { error: e.code ?? e.message }));
  const find = async (name, test, found, missing) => {
    const r = await txt(name);
    if (r.error) return info(`${name}: DNS lookup failed (${r.error}), so this could not be checked`);
    const hit = r.records.find(test);
    hit ? ok(found(hit)) : info(missing);
  };
  if (domain) {
    await find(domain, (t) => t.startsWith("v=spf1"), (t) => `SPF published: ${t.slice(0, 70)}`, "no SPF record found: add one that authorizes your SMTP provider");
    await find(`_dmarc.${domain}`, (t) => t.startsWith("v=DMARC1"), (t) => `DMARC published: ${t.slice(0, 70)}`, `no DMARC record found: add at least v=DMARC1; p=none; rua=mailto:you@${domain}`);
    const sel = process.env.MAIL_DKIM_SELECTOR;
    if (sel) await find(`${sel}._domainkey.${domain}`, (t) => /v=DKIM1|p=/.test(t), () => `DKIM key published for selector "${sel}"`, `no DKIM key at ${sel}._domainkey.${domain}: enable DKIM signing in your provider`);
    else info("DKIM not checked (set MAIL_DKIM_SELECTOR to your provider's selector to check it)");
  }
}

transporter.close();
console.log(failed ? "\nResult: FAILED. Fix the problems marked ✗ above.\n" : "\nResult: OK\n");
process.exit(failed ? 1 : 0);
