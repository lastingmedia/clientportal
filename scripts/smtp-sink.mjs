// A small SMTP server for development and tests: it speaks real SMTP (AUTH, STARTTLS, implicit TLS),
// keeps what it receives, and can misbehave on purpose. Run it standalone to watch outgoing mail:
//   node scripts/smtp-sink.mjs 2525        then   SMTP_URL=smtp://localhost:2525
import net from "node:net";
import { SMTPServer } from "smtp-server";
import { simpleParser } from "mailparser";

/** @param {{port?: number, auth?: {user: string, pass: string}, tls?: {key: string, cert: string}, implicitTls?: boolean, rejectRcpt?: RegExp, hang?: boolean}} o */
export async function startSink(o = {}) {
  const messages = [];
  if (o.hang) { // accept TCP connections and never say a word: tests client timeouts
    const sockets = new Set();
    const srv = net.createServer((s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
    await new Promise((r) => srv.listen(o.port ?? 0, "127.0.0.1", r));
    return { port: srv.address().port, messages, close: () => new Promise((r) => { sockets.forEach((s) => s.destroy()); srv.close(r); }) };
  }
  const server = new SMTPServer({
    authOptional: !o.auth,
    disabledCommands: o.tls || o.implicitTls ? [] : ["STARTTLS"], // no STARTTLS offered unless there is a certificate
    secure: !!o.implicitTls,
    ...(o.tls ? { key: o.tls.key, cert: o.tls.cert } : {}),
    allowInsecureAuth: !o.tls && !o.implicitTls, // plain-text AUTH only when the whole sink is plain on purpose
    onAuth(a, _s, cb) { o.auth && a.username === o.auth.user && a.password === o.auth.pass ? cb(null, { user: a.username }) : cb(new Error("Invalid login")); },
    onRcptTo(addr, _s, cb) { o.rejectRcpt?.test(addr.address) ? cb(Object.assign(new Error("Mailbox unavailable"), { responseCode: 550 })) : cb(); },
    onData(stream, session, cb) {
      const chunks = [];
      stream.on("data", (c) => chunks.push(c));
      stream.on("end", () => {
        const raw = Buffer.concat(chunks);
        const rawHeaders = raw.toString("utf8").split(/\r?\n\r?\n/)[0]; // exactly what was on the wire
        simpleParser(raw).then((m) => { messages.push({ rawHeaders,  envelopeTo: session.envelope.rcptTo.map((r) => r.address), secure: session.secure, authenticated: !!session.user, from: m.from?.text, to: m.to?.text, subject: m.subject, text: m.text, html: m.html || undefined, headers: Object.fromEntries(m.headers) }); cb(); }, cb);
      });
    },
  });
  await new Promise((r) => server.listen(o.port ?? 0, "127.0.0.1", r));
  return { port: server.server.address().port, messages, close: () => new Promise((r) => server.close(r)) };
}

// CLI:  node scripts/smtp-sink.mjs [port] [--tls key.pem cert.pem] [--auth user:pass] [--out received.jsonl]
if (import.meta.url === `file://${process.argv[1]}`) {
  const fs = await import("node:fs");
  const a = process.argv.slice(2);
  const arg = (flag, n = 1) => { const i = a.indexOf(flag); return i < 0 ? null : a.slice(i + 1, i + 1 + n); };
  const tls = arg("--tls", 2), auth = arg("--auth")?.[0]?.split(":"), out = arg("--out")?.[0];
  const sink = await startSink({
    port: Number(a.find((x) => /^\d+$/.test(x))) || 2525,
    ...(tls ? { tls: { key: fs.readFileSync(tls[0], "utf8"), cert: fs.readFileSync(tls[1], "utf8") } } : {}),
    ...(auth ? { auth: { user: auth[0], pass: auth.slice(1).join(":") } } : {}),
  });
  console.log(`SMTP sink on 127.0.0.1:${sink.port} ${tls ? "(STARTTLS)" : "(plain)"} ${auth ? "(login required)" : "(no login)"}. Ctrl-C to stop.`);
  setInterval(() => {
    while (sink.messages.length) {
      const m = sink.messages.shift();
      if (out) fs.appendFileSync(out, JSON.stringify(m) + "\n");
      else console.log(`\n--- mail to ${m.to}\nSubject: ${m.subject}\n${m.text}`);
    }
  }, 200);
}
