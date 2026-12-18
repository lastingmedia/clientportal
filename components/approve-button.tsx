"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

// Approves a file from the home page, without opening it first.
export default function ApproveButton({ assetId }: { assetId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function approve() {
    setBusy(true); setErr("");
    const r = await fetch(`/api/assets/${assetId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "approved" }) });
    setBusy(false);
    if (!r.ok) { setErr("Couldn't approve it. Open the file to try again."); return; }
    router.refresh();
  }
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flex: "none" }}>
      <button className="primary" disabled={busy} onClick={approve}>{busy ? "Approving…" : "Approve"}</button>
      {err && <span className="err" role="alert">{err}</span>}
    </span>
  );
}
