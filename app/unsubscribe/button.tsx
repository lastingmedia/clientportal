"use client";
import { useState } from "react";

// The page only displays; the POST below is what changes anything, so link scanners can't unsubscribe you.
export default function UnsubscribeButton({ token }: { token: string }) {
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  async function go() {
    setState("busy");
    const r = await fetch("/api/unsubscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }) });
    setState(r.ok ? "done" : "error");
  }
  if (state === "done") return <p>You're unsubscribed. You can turn notifications back on any time from Settings after signing in.</p>;
  return (
    <div style={{ display: "grid", gap: 8 }}>
      <p>Stop all notification emails for this address?</p>
      <button className="primary" onClick={go} disabled={state === "busy"}>{state === "busy" ? "Working…" : "Unsubscribe"}</button>
      {state === "error" && <span style={{ color: "var(--danger)" }}>This link is invalid.</span>}
    </div>
  );
}
