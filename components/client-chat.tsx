"use client";
import { useCallback, useState } from "react";
import { Thread, usePolling, type ThreadMessage } from "./chat-thread";

// The client's live chat with the team. In office hours the team answers here; outside them, the message still reaches the team's inbox and
// they reply by email. The thread refreshes on its own while it's open.
export default function ClientChat({ clientId, initialOpen, initialMessages, hours }: { clientId: string; initialOpen: boolean; initialMessages: ThreadMessage[]; hours: string }) {
  const [messages, setMessages] = useState(initialMessages);
  const [open, setOpen] = useState(initialOpen);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const load = useCallback(() => {
    fetch(`/api/messages?clientId=${encodeURIComponent(clientId)}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (d?.messages) { setMessages(d.messages); setOpen(d.open); }
    }).catch(() => {});
  }, [clientId]);
  usePolling(load);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.trim()) return;
    setBusy(true); setErr("");
    const r = await fetch("/api/messages", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId, body: draft }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(d.error ?? "Couldn't send that. Please try again."); return; }
    setDraft("");
    if (d.message) setMessages((m) => [...m, d.message]);
    setOpen(d.open ?? open);
    load();
  }

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <p className="badge" style={{ margin: 0 }}>
        {open ? <><strong style={{ color: "var(--ok)" }}>● We&apos;re online</strong> — you&apos;ll get a reply here shortly.</>
          : <>We&apos;re away right now. Your message goes straight to our team and we&apos;ll reply by email. Office hours: {hours}.</>}
      </p>
      <Thread messages={messages} viewer="client" />
      <form onSubmit={send} style={{ display: "grid", gap: 8 }}>
        <textarea id="chat-input" rows={3} value={draft} maxLength={2000} aria-label="Message to the team" placeholder="Ask for a change, a report, a new date, anything." onChange={(e) => setDraft(e.target.value)} />
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button className="primary" disabled={busy || !draft.trim()}>{busy ? "Sending…" : "Send"}</button>
          {err && <span className="err" role="alert">{err}</span>}
        </div>
      </form>
    </div>
  );
}
