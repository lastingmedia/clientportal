"use client";
import Link from "next/link";
import { useCallback, useState } from "react";
import { Thread, usePolling, type ThreadMessage } from "./chat-thread";
import ChromeAlerts from "./chrome-alerts";

export type Conversation = { clientId: string; clientName: string; last: string; lastAt: number; waiting: number };

// The team's side: every client's conversation, with the replies made here going to the client by email.
export default function TeamInbox({ conversations, selected, initialMessages, open }: { conversations: Conversation[]; selected: string; initialMessages: ThreadMessage[]; open: boolean }) {
  const [messages, setMessages] = useState(initialMessages);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const current = conversations.find((c) => c.clientId === selected);
  const load = useCallback(() => {
    if (!selected) return;
    fetch(`/api/messages?clientId=${encodeURIComponent(selected)}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => { if (d?.messages) setMessages(d.messages); }).catch(() => {});
  }, [selected]);
  usePolling(load);

  async function reply(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.trim() || !selected) return;
    setBusy(true); setErr("");
    const r = await fetch("/api/messages/reply", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId: selected, body: draft }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(d.error ?? "Couldn't send the reply."); return; }
    setDraft("");
    if (d.message) setMessages((m) => [...m, d.message]);
  }

  return (
    <>
    <ChromeAlerts />
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 260px) minmax(0, 1fr)", gap: 18, alignItems: "start" }}>
      <section className="csec home-panel" style={{ margin: 0 }}>
        <div className="csec-head"><h2 className="csec-name">Conversations</h2></div>
        <p className="badge" style={{ margin: "0 0 10px" }}>{open ? "In office hours" : "Outside office hours"}</p>
        {conversations.length === 0 && <p className="badge" style={{ margin: 0 }}>No messages yet.</p>}
        <div style={{ display: "grid", gap: 6 }}>
          {conversations.map((c) => (
            <Link key={c.clientId} href={`/messages?client=${c.clientId}`} className={`vrow ${c.clientId === selected ? "on" : ""}`} style={{ display: "block", padding: "10px 12px", textDecoration: "none", color: "inherit" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><strong style={{ fontSize: 14 }}>{c.clientName}</strong>{c.waiting > 0 && <span className="pill awaiting">{c.waiting} new</span>}</div>
              <div className="badge" style={{ margin: "2px 0 0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.last}</div>
            </Link>
          ))}
        </div>
      </section>
      <section className="csec home-panel" style={{ margin: 0 }}>
        {current ? (
          <>
            <div className="csec-head"><h2 className="csec-name">{current.clientName}</h2></div>
            <Thread messages={messages} viewer="team" />
            <form onSubmit={reply} style={{ display: "grid", gap: 8, marginTop: 14 }}>
              <textarea rows={3} value={draft} maxLength={2000} aria-label="Reply" placeholder="Reply to the client. They'll get it by email, and in their portal." onChange={(e) => setDraft(e.target.value)} />
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <button className="primary" disabled={busy || !draft.trim()}>{busy ? "Sending…" : "Send reply"}</button>
                {err && <span className="err" role="alert">{err}</span>}
              </div>
            </form>
          </>
        ) : <p className="badge" style={{ margin: 0 }}>Choose a conversation.</p>}
      </section>
    </div>
    </>
  );
}
