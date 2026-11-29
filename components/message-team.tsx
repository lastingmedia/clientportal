"use client";
import { useState } from "react";

// The form on a client's home page that writes to the team. With more than one client, it asks which one it's about.
export default function MessageTeam({ clients }: { clients: { id: string; name: string }[] }) {
  const [clientId, setClientId] = useState(clients[0]?.id ?? "");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setStatus(null);
    const r = await fetch("/api/messages", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId, body }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (r.ok) { setBody(""); setStatus({ ok: true, text: "Sent. The team will reply by email." }); }
    else setStatus({ ok: false, text: d.error ?? "Something went wrong. Please try again." });
  }
  return (
    <form onSubmit={send} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 10, maxWidth: 820 }}>
      {clients.length > 1 && (
        <label className="field"><span>About</span>
          <select value={clientId} onChange={(e) => setClientId(e.target.value)}>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        </label>
      )}
      <textarea style={{ width: "100%" }} value={body} onChange={(e) => setBody(e.target.value)} rows={3} maxLength={2000} aria-label="Message to the team" placeholder="Ask for a change, a report, a new date, anything. We'll reply by email." />
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <button className="primary" disabled={busy || !body.trim()}>{busy ? "Sending…" : "Send to the team"}</button>
        {status && <span className={status.ok ? "badge" : "err"} role="status">{status.text}</span>}
      </div>
    </form>
  );
}
