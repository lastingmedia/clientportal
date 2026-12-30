"use client";
import { useEffect, useState } from "react";

// Connects the Slack app with its two tokens. The browser never gets the values back, only whether they are set.
export default function SlackAppForm() {
  const [status, setStatus] = useState<{ connected: boolean } | null>(null);
  const [bot, setBot] = useState("");
  const [app, setApp] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => { fetch("/api/integrations/slack-app").then((r) => r.json()).then(setStatus).catch(() => setStatus(null)); }, []);

  async function save(botToken: string, appToken: string) {
    setBusy(true); setMsg(null);
    const r = await fetch("/api/integrations/slack-app", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ botToken, appToken }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: d.error ?? "Couldn't connect." }); return; }
    setBot(""); setApp("");
    setStatus({ connected: !!d.connected });
    setMsg({ ok: true, text: d.connected ? `Connected to ${d.team}. Client channels can be created now.` : "Disconnected." });
  }

  return (
    <section style={{ marginBottom: 24 }}>
      <h2>Slack app</h2>
      <p className="badge" style={{ margin: "0 0 10px" }}>Gives each client a private Slack channel for talking to the team. Paste the two tokens from your Slack app (api.slack.com/apps, Socket Mode on).</p>
      <p className="badge" style={{ margin: "0 0 10px" }}>{status?.connected ? "Connected." : "Not connected."}</p>
      <form className="authform" style={{ gap: 10 }} onSubmit={(e) => { e.preventDefault(); save(bot.trim(), app.trim()); }}>
        <label className="field"><span>Bot token <span className="badge">(starts with xoxb-)</span></span><input type="password" autoComplete="off" value={bot} onChange={(e) => setBot(e.target.value)} /></label>
        <label className="field"><span>App-level token <span className="badge">(starts with xapp-)</span></span><input type="password" autoComplete="off" value={app} onChange={(e) => setApp(e.target.value)} /></label>
        <div className="row" style={{ gap: 8 }}>
          <button className="primary" disabled={busy || !bot.trim() || !app.trim()}>{busy ? "Connecting…" : "Connect"}</button>
          {status?.connected && <button type="button" disabled={busy} onClick={() => save("", "")}>Disconnect</button>}
        </div>
        {msg && <span className={msg.ok ? "badge" : "err"} role="status">{msg.text}</span>}
      </form>
    </section>
  );
}
