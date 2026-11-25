"use client";
import { useState } from "react";

export default function PasswordForm({ hasPassword }: { hasPassword: boolean }) {
  const [current, setCurrent] = useState("");
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (pw !== again) return setMsg({ ok: false, text: "The two passwords don't match" });
    setBusy(true); setMsg(null);
    const r = await fetch("/api/auth/password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ current, password: pw }) });
    setBusy(false);
    if (r.ok) { setMsg({ ok: true, text: "Password changed. Other devices were signed out." }); setCurrent(""); setPw(""); setAgain(""); }
    else setMsg({ ok: false, text: (await r.json().catch(() => ({}))).error ?? "Could not change the password" });
  }
  return (
    <form onSubmit={save} className="authform" style={{ maxWidth: 360 }}>
      {hasPassword && <label className="field"><span>Current password</span><input type="password" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></label>}
      <label className="field"><span>New password (at least 10 characters)</span><input type="password" required minLength={10} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
      <label className="field"><span>Confirm new password</span><input type="password" required autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} /></label>
      {msg && <span className={msg.ok ? "badge" : "err"} role="status">{msg.text}</span>}
      <button className="primary" disabled={busy}>{busy ? "Saving…" : hasPassword ? "Change password" : "Set password"}</button>
    </form>
  );
}
