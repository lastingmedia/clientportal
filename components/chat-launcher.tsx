"use client";
import { useEffect, useState } from "react";
import ClientChat from "./client-chat";
import type { ThreadMessage } from "./chat-thread";

// "Chat with the team": a button that opens a chat window in the corner of the page, like a chat assistant. Closes with the × or Escape.
export default function ChatLauncher({ chat }: { chat: { clientId: string; open: boolean; messages: ThreadMessage[]; hours: string } | null }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!show) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setShow(false); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [show]);
  return (
    <>
      <button className="btn-like primary" onClick={() => setShow(true)} aria-haspopup="dialog">Chat with the team</button>
      {show && (
        <div role="dialog" aria-label="Chat with the team" style={{ position: "fixed", right: 20, bottom: 20, zIndex: 90, width: "min(400px, calc(100vw - 40px))", maxHeight: "min(640px, calc(100vh - 40px))", overflowY: "auto", background: "var(--panel)", border: "1px solid var(--line-2)", borderRadius: 16, boxShadow: "var(--shadow)", padding: 16 }}>
          <div style={{ display: "flex", alignItems: "center", marginBottom: 12 }}>
            <strong style={{ fontSize: 15, flex: 1 }}>Chat with the team</strong>
            <button className="linkbtn" aria-label="Close chat" onClick={() => setShow(false)} style={{ fontSize: 18, lineHeight: 1 }}>×</button>
          </div>
          {chat
            ? <ClientChat clientId={chat.clientId} initialOpen={chat.open} initialMessages={chat.messages} hours={chat.hours} />
            : <p className="badge" style={{ margin: 0 }}>The chat opens once your account is linked to a client. Ask the team if you need that set up.</p>}
        </div>
      )}
    </>
  );
}
