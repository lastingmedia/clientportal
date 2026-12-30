"use client";
import { useEffect, useState } from "react";

type Status = { connected: boolean; name: string | null; configured: boolean };

// The client's private Slack channel: created here, and portal chat and replies flow through it once it exists.
export default function SlackChannelPanel({ clientId }: { clientId: string }) {
  const [s, setS] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    fetch(`/api/clients/${clientId}/slack-channel`).then((r) => r.json()).then(setS).catch(() => setS(null));
  }, [clientId]);

  async function create() {
    setBusy(true); setErr("");
    const r = await fetch(`/api/clients/${clientId}/slack-channel`, { method: "POST", headers: { "Content-Type": "application/json" } });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(d.error ?? "Couldn't create the channel."); return; }
    setS(d);
  }

  if (!s) return null;
  return (
    <div style={{ display: "grid", gap: 6 }}>
      {s.connected ? (
        <span className="badge">Connected to the private Slack channel <strong>#{s.name}</strong>. Invite your team to it in Slack.</span>
      ) : s.configured ? (
        <>
          <span className="badge">No Slack channel yet. Create a private one for this client.</span>
          <button type="button" className="primary" style={{ justifySelf: "start" }} disabled={busy} onClick={create}>{busy ? "Creating…" : "Create Slack channel"}</button>
        </>
      ) : (
        <span className="badge">Connect the Slack app in Settings &gt; Integrations to create a channel for this client.</span>
      )}
      {err && <span className="err" role="alert">{err}</span>}
    </div>
  );
}
