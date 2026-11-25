"use client";
import { useState } from "react";

// Choosing a password from an invitation or reset link signs you in.
export default function SetPassword({ token, next }: { token: string; next: string }) {
  const [pw, setPw] = useState("");
  const [again, setAgain] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [needCode, setNeedCode] = useState(false);
  const [code, setCode] = useState("");
  async function go(e: React.FormEvent) {
    e.preventDefault();
    if (pw !== again) return setErr("The two passwords don't match");
    setBusy(true); setErr("");
    const r = await fetch("/api/auth/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, password: pw, ...(needCode ? { code } : {}) }) });
    if (r.ok) { window.location.replace(next); return; }
    setBusy(false);
    const d = await r.json().catch(() => ({}));
    if (d.needs2fa) setNeedCode(true);
    setErr(d.error ?? "Something went wrong");
  }
  return (
    <form onSubmit={go} className="authform">
      <label className="field"><span>New password (at least 10 characters)</span><input type="password" required minLength={10} autoFocus autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
      <label className="field"><span>Confirm password</span><input type="password" required autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} /></label>
      {needCode && <label className="field"><span>Code from your authenticator app (or a backup code)</span><input required autoFocus autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} /></label>}
      {err && <><span className="err" role="alert">{err}</span>{!needCode && <a href="/login">Request a new link</a>}</>}
      <button className="primary" disabled={busy}>{busy ? "Saving…" : "Set password and sign in"}</button>
    </form>
  );
}
