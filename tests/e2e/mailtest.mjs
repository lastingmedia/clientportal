import { pathToFileURL } from "node:url";
const APP = process.env.APP_DIR || process.cwd();
const { startSink } = await import(pathToFileURL(APP + "/scripts/smtp-sink.mjs").href);
import { spawn } from "node:child_process";
import fs from "node:fs";
const S = process.argv[2], D = APP;
const key = fs.readFileSync(`${S}/tls/key.pem`, "utf8"), cert = fs.readFileSync(`${S}/tls/cert.pem`, "utf8");
let pass = 0, fail = 0;
const chk = (l, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${l}${ok ? "" : `  (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`); };
// async on purpose: the sink runs in THIS process, so a blocking spawnSync would freeze the server it talks to
const exec = (args, env, timeout = 60000) => new Promise((res) => { const t0 = Date.now(); const c = spawn("node", args, { cwd: D, env: { PATH: process.env.PATH, ...env } }); let out = "", err = ""; c.stdout.on("data", (d) => out += d); c.stderr.on("data", (d) => err += d); const k = setTimeout(() => c.kill(), timeout); c.on("close", (code) => { clearTimeout(k); res({ code, out: out + err, stderr: err, secs: (Date.now() - t0) / 1000 }); }); });
const run = (url, args = [], extra = {}) => exec(["scripts/mail-test.mjs", ...args], { SMTP_URL: url, MAIL_FROM: "Review <no-reply@example.test>", ...extra });

console.log("== plain server, no auth (the check always runs as production: STARTTLS required)");
let sink = await startSink();
let r = await run(`smtp://127.0.0.1:${sink.port}`, ["a@example.test"]);
chk("plain SMTP is refused because production requires TLS", [r.code, /✗/.test(r.out), /STARTTLS|TLS/.test(r.out)], [1, true, true]);
chk("...and nothing was delivered in the clear", sink.messages.length, 0);
console.log(r.out.split("\n").filter(l => /✗|·/.test(l)).join("\n")); await sink.close();

console.log("\n== STARTTLS + login, certificate trusted via NODE_EXTRA_CA_CERTS");
sink = await startSink({ tls: { key, cert }, auth: { user: "mailer", pass: "s3cret" } });
const trust = { NODE_EXTRA_CA_CERTS: `${S}/tls/cert.pem` };
r = await run(`smtp://mailer:s3cret@localhost:${sink.port}`, ["rcpt@example.test"], trust);
chk("verify + send succeed", [r.code, /Result: OK/.test(r.out)], [0, true]);
chk("server received exactly one message", sink.messages.length, 1);
let m = sink.messages[0] ?? {};
chk("it arrived encrypted AND authenticated", [m.secure, m.authenticated], [true, true]);
chk("recipient, sender and subject are right", [m.envelopeTo, /^"?Review"? <no-reply@example.test>$/.test(m.from ?? ""), m.subject], [["rcpt@example.test"], true, "Review: SMTP test"]);
chk("password is never printed", /s3cret/.test(r.out), false);
chk("login name is printed, password masked", /mailer \/ password \*{4}/.test(r.out), true);
chk("auto-responders told to stay quiet", m.headers?.["auto-submitted"], "auto-generated");
console.log(r.out.split("\n").filter(l => /✓|✗|·|Result/.test(l)).join("\n"));

console.log("\n== verify-only (no recipient): connects and logs in, sends nothing");
const n0 = sink.messages.length; r = await run(`smtp://mailer:s3cret@localhost:${sink.port}`, [], trust);
chk("succeeds without sending", [r.code, sink.messages.length - n0], [0, 0]);

console.log("\n== wrong password");
r = await run(`smtp://mailer:WRONG@localhost:${sink.port}`, ["rcpt@example.test"], trust);
chk("fails with a clear auth message", [r.code, /EAUTH|Invalid login/.test(r.out), /app password|credentials/i.test(r.out)], [1, true, true]);

console.log("\n== untrusted certificate (self-signed, CA NOT trusted)");
r = await run(`smtp://mailer:s3cret@localhost:${sink.port}`, ["rcpt@example.test"]);
chk("refused: certificates are verified, there is no bypass", [r.code, /self.signed|certificate/i.test(r.out)], [1, true]);
chk("no credentials or mail reached the server", sink.messages.length, 1);
await sink.close();

console.log("\n== implicit TLS (smtps)");
sink = await startSink({ implicitTls: true, tls: { key, cert }, auth: { user: "u", pass: "p" } });
r = await run(`smtps://u:p@localhost:${sink.port}`, ["x@example.test"], trust);
chk("smtps works", [r.code, sink.messages[0]?.secure], [0, true]); await sink.close();

console.log("\n== recipient rejected by the server");
sink = await startSink({ tls: { key, cert }, rejectRcpt: /blocked@/ });
r = await run(`smtp://localhost:${sink.port}`, ["blocked@example.test"], trust);
chk("reported as a rejected recipient / sender problem", [r.code, /EENVELOPE|rejected|550|Mailbox unavailable/i.test(r.out)], [1, true]);
console.log(r.out.split("\n").filter(l => /✗|·/.test(l)).join("\n")); await sink.close();

console.log("\n== nothing listening");
r = await run("smtp://127.0.0.1:1", ["x@example.test"]);
chk("connection refused is explained", [r.code, /ECONNREFUSED/.test(r.out), /Nothing is listening/.test(r.out)], [1, true, true]);

console.log("\n== server accepts the connection but never answers");
sink = await startSink({ hang: true });
r = await run(`smtp://127.0.0.1:${sink.port}`, ["x@example.test"]);
chk("gives up within ~10 s instead of hanging", [r.code, r.secs < 25], [1, true]);
console.log(`   (took ${r.secs.toFixed(1)}s)`, r.out.split("\n").filter(l => /✗|·/.test(l)).join(" | ")); await sink.close();

console.log("\n== bad configuration");
r = await exec(["scripts/mail-test.mjs"], {});
chk("no SMTP_URL -> exit 2 with a hint", [r.code, /SMTP_URL is not set/.test(r.stderr)], [2, true]);
r = await exec(["scripts/mail-test.mjs"], { SMTP_URL: "not a url" });
chk("malformed SMTP_URL -> exit 2", r.code, 2);
console.log(`\npassed=${pass} failed=${fail}`);
