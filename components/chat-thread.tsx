"use client";
import { useEffect, useRef } from "react";

export type ThreadMessage = { id: string; fromTeam: boolean; body: string; at: number; author: string };

// One conversation: the messages in order, with the team's on the left and the client's on the right.
export function Thread({ messages, viewer }: { messages: ThreadMessage[]; viewer: "client" | "team" }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [messages.length]);
  if (messages.length === 0) return <p className="badge" style={{ margin: 0 }}>No messages yet.</p>;
  return (
    <div style={{ display: "grid", gap: 10, maxHeight: 360, overflowY: "auto", paddingRight: 4 }}>
      {messages.map((m) => {
        const mine = viewer === "client" ? !m.fromTeam : m.fromTeam;
        return (
          <div key={m.id} style={{ justifySelf: mine ? "end" : "start", maxWidth: "82%", textAlign: "left" }}>
            <div className="badge" style={{ margin: "0 0 3px", fontSize: 12, textAlign: mine ? "right" : "left" }}>{m.author} · {new Date(m.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</div>
            <div style={{ background: mine ? "var(--accent)" : "var(--panel-2)", color: mine ? "var(--on-accent)" : "var(--text)", borderRadius: 12, padding: "9px 12px", whiteSpace: "pre-wrap", fontSize: 14, lineHeight: 1.45 }}>{m.body}</div>
          </div>
        );
      })}
      <div ref={end} />
    </div>
  );
}

// Keeps a conversation up to date while it's on screen.
export function usePolling(load: () => void, ms = 10000) {
  useEffect(() => {
    const t = setInterval(load, ms);
    return () => clearInterval(t);
  }, [load, ms]);
}
