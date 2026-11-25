"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

type Site = { workspaceName: string; defaultFrequency: string; sessionDays: number; require2fa: boolean };

export default function SiteForm({ initial, frequencies, sessionRange }: { initial: Site; frequencies: { value: string; label: string }[]; sessionRange: [number, number] }) {
  const router = useRouter();
  const [v, setV] = useState<Site>(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const r = await fetch("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...v, sessionDays: Number(v.sessionDays) }) });
    setBusy(false);
    if (r.ok) { setMsg({ ok: true, text: "Saved" }); router.refresh(); }
    else setMsg({ ok: false, text: (await r.json().catch(() => ({}))).error ?? "Could not save" });
  }
  const dirty = JSON.stringify(v) !== JSON.stringify(initial);
  return (
    <form onSubmit={save} className="authform" style={{ gap: 18 }}>
      <label className="field"><span>Site name</span>
        <input value={v.workspaceName} maxLength={60} placeholder="Workspace" onChange={(e) => setV({ ...v, workspaceName: e.target.value })} />
        <span className="badge">Shown under project cards, in the browser tab, and in emails. Leave blank for “Workspace”.</span></label>
      <label className="field"><span>Default email notifications</span>
        <select value={v.defaultFrequency} onChange={(e) => setV({ ...v, defaultFrequency: e.target.value })}>{frequencies.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}</select>
        <span className="badge">For people who haven't chosen their own in Settings. Anyone can still change theirs.</span></label>
      <label className="field"><span>Stay signed in for (days)</span>
        <input type="number" min={sessionRange[0]} max={sessionRange[1]} value={v.sessionDays} onChange={(e) => setV({ ...v, sessionDays: Number(e.target.value) })} style={{ maxWidth: 120 }} />
        <span className="badge">Applies to new sign-ins. {sessionRange[0]}–{sessionRange[1]} days.</span></label>
      <label className="row" style={{ gap: 10, cursor: "pointer", alignItems: "flex-start" }}>
        <input type="checkbox" style={{ width: "auto", marginTop: 4 }} checked={v.require2fa} onChange={(e) => setV({ ...v, require2fa: e.target.checked })} />
        <span>Ask team members to turn on two-factor sign-in<span className="badge" style={{ display: "block" }}>Team members who haven&apos;t set it up see a reminder on every page. Clients are not asked.</span></span>
      </label>
      {msg && <span className={msg.ok ? "badge" : "err"} role="status">{msg.text}</span>}
      <div><button className="primary" disabled={busy || !dirty}>{busy ? "Saving…" : "Save changes"}</button></div>
    </form>
  );
}
