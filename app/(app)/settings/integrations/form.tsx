"use client";
import { useCallback, useEffect, useState } from "react";

type Result = { ok: boolean; status: number | null; message: string; at: number };
type View = { slack: string | null; webhook: string | null; hasSecret: boolean; secret: string | null; events: string[]; allEvents: { key: string; label: string }[]; last: { slack: Result | null; webhook: Result | null } };

export default function Form() {
  const [v, setV] = useState<View | null>(null);
  const [slack, setSlack] = useState("");
  const [hook, setHook] = useState("");
  const [msg, setMsg] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);

  const load = useCallback(async () => { const r = await fetch("/api/integrations"); if (r.ok) setV(await r.json()); }, []);
  useEffect(() => { load(); }, [load]);

  async function patch(body: object, where: string) {
    setBusy(true);
    const r = await fetch("/api/integrations", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setMsg((m) => ({ ...m, [where]: { ok: false, text: d.error ?? "Could not save" } })); return false; }
    setV(d); if (d.secret) setSecret(d.secret);
    setMsg((m) => ({ ...m, [where]: { ok: true, text: "Saved" } }));
    return true;
  }
  async function test(target: "slack" | "webhook") {
    setBusy(true); setMsg((m) => ({ ...m, [target]: { ok: true, text: "Sending…" } }));
    const r = await fetch("/api/integrations/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ target }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    setMsg((m) => ({ ...m, [target]: { ok: !!d.ok, text: d.ok ? "Sent. Check the other end." : d.message ?? d.error ?? "Failed" } }));
    load();
  }
  if (!v) return <span className="muted">Loading…</span>;
  const ago = (r: Result | null) => (r ? `${r.ok ? "Last delivery worked" : `Last delivery failed: ${r.message}`} · ${new Date(r.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}` : "Nothing sent yet");

  return (
    <div style={{ display: "grid", gap: 26 }}>
      <section style={{ display: "grid", gap: 10 }}>
        <h2>Slack</h2>
        <p className="badge" style={{ margin: 0 }}>In Slack, create an <b>Incoming Webhook</b> for the channel you want, and paste its address here.</p>
        <div className="linkbox">
          <input placeholder={v.slack ?? "https://hooks.slack.com/services/…"} value={slack} onChange={(e) => setSlack(e.target.value)} aria-label="Slack webhook address" />
          <button className="primary" disabled={busy || !slack.trim()} onClick={async () => { if (await patch({ slack }, "slack")) setSlack(""); }}>Save</button>
        </div>
        {v.slack && <div className="row" style={{ gap: 8 }}><span className="badge">Connected: {v.slack}</span><button disabled={busy} onClick={() => test("slack")}>Send a test</button><button disabled={busy} onClick={() => patch({ slack: "" }, "slack")}>Disconnect</button></div>}
        {v.slack && <span className="badge">{ago(v.last.slack)}</span>}
        {msg.slack && <span className={msg.slack.ok ? "badge" : "err"} role="status">{msg.slack.text}</span>}
      </section>

      <section style={{ display: "grid", gap: 10 }}>
        <h2>Webhook</h2>
        <p className="badge" style={{ margin: 0 }}>A JSON message is posted to this address for each event, signed with a secret so the receiver can check it came from you (<code>X-Review-Signature: sha256=…</code>, an HMAC of the body).</p>
        <div className="linkbox">
          <input placeholder={v.webhook ?? "https://example.com/hooks/review"} value={hook} onChange={(e) => setHook(e.target.value)} aria-label="Webhook address" />
          <button className="primary" disabled={busy || !hook.trim()} onClick={async () => { if (await patch({ webhook: hook }, "webhook")) setHook(""); }}>Save</button>
        </div>
        {v.webhook && <div className="row" style={{ gap: 8, flexWrap: "wrap" }}><span className="badge">Sending to: {v.webhook}</span><button disabled={busy} onClick={() => test("webhook")}>Send a test</button><button disabled={busy} onClick={() => patch({ newSecret: true }, "webhook")}>New secret</button><button disabled={busy} onClick={() => patch({ webhook: "" }, "webhook")}>Disconnect</button></div>}
        {secret && <div className="linkbox"><input readOnly value={secret} onFocus={(e) => e.currentTarget.select()} aria-label="Signing secret" /><button onClick={() => navigator.clipboard?.writeText(secret)}>Copy</button></div>}
        {secret && <span className="badge">This is the signing secret. Copy it now: it won&apos;t be shown again.</span>}
        {v.webhook && <span className="badge">{ago(v.last.webhook)}</span>}
        {msg.webhook && <span className={msg.webhook.ok ? "badge" : "err"} role="status">{msg.webhook.text}</span>}
      </section>

      <section style={{ display: "grid", gap: 8 }}>
        <h2>What to send</h2>
        {v.allEvents.map((e) => (
          <label key={e.key} className="row" style={{ gap: 10, cursor: "pointer" }}>
            <input type="checkbox" style={{ width: "auto" }} checked={v.events.includes(e.key)} disabled={busy}
              onChange={(ev) => patch({ events: ev.target.checked ? [...v.events, e.key] : v.events.filter((k) => k !== e.key) }, "events")} />{e.label}
          </label>
        ))}
        {msg.events && <span className={msg.events.ok ? "badge" : "err"} role="status">{msg.events.text}</span>}
      </section>
    </div>
  );
}
