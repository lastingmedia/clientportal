"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Thread, usePolling, type ThreadMessage } from "./chat-thread";

type Conv = { id: string; title: string; updatedAt: number; last: string | null; lastFromTeam: boolean };
type Hit = { id: string; body: string; at: number; fromTeam: boolean; conversationId: string; title: string };
type View = "list" | "thread" | "new" | "search";
const GENERAL: Conv = { id: "general", title: "General", updatedAt: 0, last: null, lastFromTeam: false };

// "3m ago", "2h ago", "5d ago", then the date
function ago(at: number): string {
  if (!at) return "";
  const mins = Math.round((Date.now() - at) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)}h ago`;
  if (mins < 60 * 24 * 7) return `${Math.round(mins / 1440)}d ago`;
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// The client's chat with the team. Home is a list of conversations; each one opens to its own thread. Search looks through all of them.
// In office hours the team answers here; outside them the message still reaches the team's inbox and they reply by email.
export default function ClientChat({ clientId, initialOpen, initialMessages, hours }: { clientId: string; initialOpen: boolean; initialMessages: ThreadMessage[]; hours: string }) {
  const [view, setView] = useState<View>("list");
  const [messages, setMessages] = useState(initialMessages);
  const [open, setOpen] = useState(initialOpen);
  const [convs, setConvs] = useState<Conv[]>([GENERAL]);
  const [active, setActive] = useState(GENERAL.id);
  const activeRef = useRef(active);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);

  // The last messages seen for each conversation, so opening one shows them at once while the newest come in behind
  const cache = useRef<Record<string, ThreadMessage[]>>({ [GENERAL.id]: initialMessages });

  const fetchConv = useCallback((convId: string) => fetch(`/api/messages?clientId=${encodeURIComponent(clientId)}&conversation=${encodeURIComponent(convId)}`, { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (!d?.messages) return null;
      cache.current[convId] = d.messages;
      return d;
    }).catch(() => null), [clientId]);

  const load = useCallback(() => {
    const wanted = active;
    fetchConv(wanted).then((d) => {
      if (!d || activeRef.current !== wanted) return; // ignore a reply for a conversation that is no longer open
      setMessages(d.messages); setOpen(d.open);
      if (Array.isArray(d.conversations)) setConvs(d.conversations);
    });
  }, [active, fetchConv]);
  usePolling(load);
  useEffect(() => { load(); }, [load]);

  // Fetch the other conversations in the background, so they open with their messages already there
  useEffect(() => {
    for (const c of convs) if (!cache.current[c.id]) void fetchConv(c.id);
  }, [convs, fetchConv]);

  function openConversation(id: string) {
    activeRef.current = id;
    setActive(id);
    setMessages(cache.current[id] ?? []);
    setErr("");
    setView("thread");
  }

  // Search runs as you type, after a short pause
  useEffect(() => {
    if (view !== "search") return;
    const q = query.trim();
    if (!q) { setHits([]); return; }
    const t = setTimeout(() => {
      fetch(`/api/messages?clientId=${encodeURIComponent(clientId)}&q=${encodeURIComponent(q)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null)).then((d) => { if (d?.results) setHits(d.results); }).catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [query, view, clientId]);

  async function createConversation(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setBusy(true); setErr("");
    const r = await fetch("/api/messages/conversations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId, title: newTitle }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(d.error ?? "Couldn't start that conversation. Please try again."); return; }
    setNewTitle("");
    setConvs((c) => [{ ...d.conversation, last: null, lastFromTeam: false }, ...c.filter((x) => x.id !== d.conversation.id)]);
    openConversation(d.conversation.id);
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.trim()) return;
    const sentIn = active;
    setBusy(true); setErr("");
    const r = await fetch("/api/messages", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId, body: draft, conversationId: sentIn }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(d.error ?? "Couldn't send that. Please try again."); return; }
    setDraft("");
    if (d.message) cache.current[sentIn] = [...(cache.current[sentIn] ?? []), d.message];
    if (d.message && activeRef.current === sentIn) setMessages((m) => [...m, d.message]);
    setOpen(d.open ?? open);
    load();
  }

  const activeTitle = convs.find((c) => c.id === active)?.title ?? "General";
  const status = open
    ? <><span style={{ color: "var(--ok)" }}>●</span> Our team is in office hours now.</>
    : <>Our team is out of office hours. Office hours: {hours}.</>;

  return (
    <div style={{ display: "grid", gap: 12 }}>
      {view === "thread" ? (
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <button type="button" className="linkbtn" aria-label="Back to conversations" onClick={() => { setView("list"); load(); }} style={{ fontSize: 18, lineHeight: 1 }}>‹</button>
          <strong style={{ fontSize: 14 }}>{activeTitle}</strong>
        </div>
      ) : (
        <div style={{ textAlign: "center", display: "grid", gap: 4, padding: "6px 0 2px" }}>
          <img src="/brand/lasting-media-mark-black.jpg" alt="" aria-hidden="true" style={{ margin: "0 auto", width: 56, height: 56, objectFit: "contain", borderRadius: "50%", background: "#fff", border: "1px solid var(--line)", padding: 10, boxSizing: "border-box" }} />
          <strong style={{ fontSize: 15 }}>Lasting Media</strong>
          <span className="badge" style={{ margin: 0 }}>Got a question? We&apos;d love to help you!</span>
          <span className="badge" style={{ margin: 0 }}>{status}</span>
        </div>
      )}

      {view === "list" && (
        <div role="list" aria-label="Your conversations" style={{ display: "grid", border: "1px solid var(--line)", borderRadius: 10, overflow: "hidden" }}>
          {convs.map((c) => (
            <button key={c.id} type="button" role="listitem" onClick={() => openConversation(c.id)} style={{ display: "grid", gap: 2, textAlign: "left", padding: "12px 14px", borderRadius: 0, border: 0, borderBottom: "1px solid var(--line)", background: "transparent" }}>
              <span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <strong style={{ fontSize: 14 }}>{c.title}</strong>
                <span className="badge" style={{ margin: 0 }}>{ago(c.updatedAt)}</span>
              </span>
              <span className="badge" style={{ margin: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {c.last ? `${c.lastFromTeam ? "Lasting Media" : "You"}: ${c.last}` : "No messages yet"}
              </span>
            </button>
          ))}
          <button type="button" onClick={() => setView("new")} style={{ textAlign: "left", padding: "12px 14px", border: 0, borderRadius: 0, background: "transparent", color: "var(--accent)" }}>+ Start a new conversation</button>
        </div>
      )}

      {view === "new" && (
        <form onSubmit={createConversation} style={{ display: "grid", gap: 8 }}>
          <label className="badge" htmlFor="new-conv-name" style={{ margin: 0 }}>What&apos;s this conversation about?</label>
          <input id="new-conv-name" value={newTitle} maxLength={60} placeholder="e.g. Episode 12 edits" onChange={(e) => setNewTitle(e.target.value)} />
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <button className="primary" disabled={busy || !newTitle.trim()}>{busy ? "Starting…" : "Start"}</button>
            <button type="button" onClick={() => setView("list")}>Cancel</button>
            {err && <span className="err" role="alert">{err}</span>}
          </div>
        </form>
      )}

      {view === "search" && (
        <div style={{ display: "grid", gap: 8 }}>
          <input type="search" value={query} placeholder="Search your messages" aria-label="Search your messages" onChange={(e) => setQuery(e.target.value)} />
          {query.trim() && hits.length === 0 && <p className="badge" style={{ margin: 0 }}>No messages match that.</p>}
          {hits.map((h) => (
            <button key={h.id} type="button" onClick={() => openConversation(h.conversationId)} style={{ display: "grid", gap: 2, textAlign: "left", padding: "10px 12px", border: "1px solid var(--line)", borderRadius: 10, background: "transparent" }}>
              <span className="badge" style={{ margin: 0 }}>{h.title} · {h.fromTeam ? "Lasting Media" : "You"} · {ago(h.at)}</span>
              <span style={{ fontSize: 13 }}>{h.body.slice(0, 160)}</span>
            </button>
          ))}
        </div>
      )}

      {view === "thread" && (
        <>
          <Thread messages={messages} viewer="client" />
          <form onSubmit={send} style={{ display: "grid", gap: 8 }}>
            <textarea id="chat-input" rows={3} value={draft} maxLength={2000} aria-label="Message to the team" placeholder="Ask for a change, a report, a new date, anything." onChange={(e) => setDraft(e.target.value)} />
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <button className="primary" disabled={busy || !draft.trim()}>{busy ? "Sending…" : "Send"}</button>
              {err && <span className="err" role="alert">{err}</span>}
            </div>
          </form>
        </>
      )}

      {(view === "list" || view === "search") && (
        <div style={{ display: "flex", justifyContent: "space-around", borderTop: "1px solid var(--line)", paddingTop: 10, gap: 8 }}>
          <button type="button" className="primary" onClick={() => openConversation(GENERAL.id)}>Send us a message</button>
          <button type="button" aria-pressed={view === "search"} onClick={() => setView(view === "search" ? "list" : "search")}>{view === "search" ? "Close search" : "Search"}</button>
        </div>
      )}
    </div>
  );
}
