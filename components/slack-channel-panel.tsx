"use client";
import { useEffect, useState } from "react";

type Status = { connected: boolean; name: string | null; configured: boolean };
type Option = { id: string; name: string; member: boolean; linkedTo: string | null };

// The client's private Slack channel: created here, and portal chat and replies flow through it once it exists.
export default function SlackChannelPanel({ clientId }: { clientId: string }) {
  const [s, setS] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [options, setOptions] = useState<Option[] | null>(null);
  const [pick, setPick] = useState("");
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

  async function openLink() {
    setErr(""); setBusy(true);
    const r = await fetch(`/api/clients/${clientId}/slack-channel?options=1`, { cache: "no-store" });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(d.error ?? "Couldn't load the Slack channels."); return; }
    setOptions(d.channels);
    setPick(d.channels.find((c: Option) => c.member && !c.linkedTo)?.id ?? "");
  }

  async function link() {
    if (!pick) return;
    setBusy(true); setErr("");
    const r = await fetch(`/api/clients/${clientId}/slack-channel`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ channelId: pick }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(d.error ?? "Couldn't link that channel."); return; }
    setOptions(null);
    setS(d);
  }

  if (!s) return null;
  return (
    <div style={{ display: "grid", gap: 6 }}>
      {s.connected ? (
        <span className="badge">Connected to the private Slack channel <strong>#{s.name}</strong>. Invite your team to it in Slack.</span>
      ) : s.configured ? (
        <>
          <span className="badge">No Slack channel yet. Create a private one for this client, or link a channel that already exists.</span>
          {options === null ? (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" className="primary" disabled={busy} onClick={create}>{busy ? "Working…" : "Create Slack channel"}</button>
              <button type="button" disabled={busy} onClick={openLink}>Link an existing channel</button>
            </div>
          ) : (
            <div style={{ display: "grid", gap: 8 }}>
              {options.length === 0 ? (
                <span className="badge">No channels yet. Invite the app to a channel first: type /invite @Lasting Media Portal in it, then try again.</span>
              ) : (
                <>
                  <label className="badge" htmlFor="slack-channel-pick" style={{ margin: 0 }}>Channel</label>
                  <select id="slack-channel-pick" value={pick} onChange={(e) => setPick(e.target.value)}>
                    {options.map((c) => (
                      <option key={c.id} value={c.id} disabled={!c.member || !!c.linkedTo}>
                        #{c.name}{!c.member ? " (invite the app first)" : ""}{c.linkedTo ? ` (linked to ${c.linkedTo})` : ""}
                      </option>
                    ))}
                  </select>
                </>
              )}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {options.length > 0 && <button type="button" className="primary" disabled={busy || !pick} onClick={link}>{busy ? "Linking…" : "Link channel"}</button>}
                <button type="button" disabled={busy} onClick={() => setOptions(null)}>Cancel</button>
              </div>
            </div>
          )}
        </>
      ) : (
        <span className="badge">Connect the Slack app in Settings &gt; Integrations to create a channel for this client.</span>
      )}
      {err && <span className="err" role="alert">{err}</span>}
    </div>
  );
}
