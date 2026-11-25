"use client";
import { useState } from "react";

export default function EmailPanel({ to }: { to: string }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true); setMsg(null);
    const r = await fetch("/api/settings/test-email", { method: "POST" });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: d.mode === "smtp" ? `Sent. Check the inbox of ${d.to}.` : "No mail server is configured, so the message was printed to the server console." } : { ok: false, text: d.error ?? "Could not send" });
  }
  return (
    <div style={{ marginTop: 22, display: "grid", gap: 10 }}>
      <div><button className="primary" onClick={send} disabled={busy}>{busy ? "Sending…" : `Send a test email to ${to}`}</button></div>
      {msg && <span className={msg.ok ? "badge" : "err"} role="status">{msg.text}</span>}
    </div>
  );
}
