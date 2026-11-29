"use client";
import { useEffect, useState } from "react";

// The Mailchimp connection for newsletter sign-ups and The Lasting Press tag. Saved after Mailchimp has checked the key and the list.
export default function MailchimpSettings() {
  const [status, setStatus] = useState<{ connected: boolean; listId: string; tag: string; keyEnding: string } | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [listId, setListId] = useState("");
  const [tag, setTag] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    fetch("/api/integrations/mailchimp").then((r) => r.json()).then((d) => { setStatus(d); setListId(d.listId ?? ""); setTag(d.tag ?? "LMP"); }).catch(() => setStatus({ connected: false, listId: "", tag: "LMP", keyEnding: "" }));
  }, []);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const r = await fetch("/api/integrations/mailchimp", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ apiKey, listId, tag }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setMsg({ ok: false, text: d.error ?? "Couldn't connect to Mailchimp." }); return; }
    setStatus(d); setApiKey("");
    setMsg({ ok: true, text: "Connected to Mailchimp." });
  }
  return (
    <section className="vrow" style={{ display: "block", padding: "16px 18px", marginBottom: 18 }}>
      <strong>Mailchimp</strong>
      <p className="badge" style={{ margin: "6px 0 12px" }}>Clients who say yes to news go on this list. Clients who say yes to The Lasting Press also get the tag below.</p>
      <p className="badge" style={{ margin: "0 0 12px" }}>{status === null ? "Checking…" : status.connected ? `Connected. List ${status.listId}, tag ${status.tag}${status.keyEnding ? `, key ends …${status.keyEnding}` : ""}.` : "Not connected yet."}</p>
      <form onSubmit={save} style={{ display: "grid", gap: 10, maxWidth: 480 }}>
        <label className="field"><span>API key <span className="badge">(ends in -us and a number)</span></span><input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={status?.connected ? "Leave blank to keep the current key" : "Paste your API key"} autoComplete="off" /></label>
        <label className="field"><span>Audience (list) ID</span><input value={listId} onChange={(e) => setListId(e.target.value)} placeholder="e.g. a1b2c3d4e5" /></label>
        <label className="field"><span>The Lasting Press tag</span><input value={tag} maxLength={40} onChange={(e) => setTag(e.target.value)} /></label>
        <div><button className="primary" disabled={busy || (!apiKey.trim() && !status?.connected) || !listId.trim()}>{busy ? "Checking with Mailchimp…" : "Save and check"}</button></div>
      </form>
      {msg && <p className={msg.ok ? "badge" : "err"} role="status" style={{ margin: "10px 0 0" }}>{msg.text}</p>}
    </section>
  );
}
