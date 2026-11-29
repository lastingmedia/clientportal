"use client";
import { useState } from "react";

// Connects the kickoff calendar (hello@lastingmedia.com). Shown to admins on the Integrations page.
export default function SchedulerConnect({ connected, notice }: { connected: boolean; notice: string | null }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function connect() {
    setBusy(true); setErr(null);
    const r = await fetch("/api/scheduler/google/connect", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.url) { window.location.assign(d.url); return; }
    setBusy(false); setErr(d.error ?? "Couldn't start the sign-in.");
  }
  const msg = notice === "connected" ? "Connected. Clients can now pick their kickoff time."
    : notice === "denied" ? "The sign-in was cancelled."
    : notice === "error" ? "The sign-in didn't finish. Please try again." : null;
  return (
    <section className="vrow" style={{ display: "block", padding: "16px 18px", marginBottom: 18 }}>
      <strong>Kickoff calendar</strong>
      <p className="badge" style={{ margin: "6px 0 12px" }}>Sign in as hello@lastingmedia.com. Clients pick a kickoff time from its free hours, and the call is added to that calendar.</p>
      <p className="badge" style={{ margin: "0 0 12px" }}>{connected ? "Connected." : "Not connected yet."}</p>
      <button className="primary" disabled={busy} onClick={connect}>{busy ? "Opening Google…" : connected ? "Reconnect hello@ calendar" : "Connect hello@ calendar"}</button>
      {msg && <p className="badge" role="status" style={{ margin: "10px 0 0" }}>{msg}</p>}
      {err && <p className="err" role="alert" style={{ margin: "10px 0 0" }}>{err}</p>}
    </section>
  );
}
