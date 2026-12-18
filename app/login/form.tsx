"use client";
import { useState } from "react";

export default function LoginForm({ next }: { next: string }) {
  const [mode, setMode] = useState<"login" | "forgot" | "sent" | "mfa">("login");
  const [challenge, setChallenge] = useState("");
  const [code, setCode] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function post(url: string, body: object) {
    setBusy(true); setErr("");
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setBusy(false);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) setErr(d.error ?? "Something went wrong");
    else if (d.mfa) { setChallenge(d.challenge); setMode("mfa"); setCode(""); return false; } // password right; the authenticator code comes next
    return r.ok;
  }
  async function login(e: React.FormEvent) {
    e.preventDefault();
    if (await post("/api/auth/login", { email, password })) window.location.replace(next);
  }
  async function mfa(e: React.FormEvent) {
    e.preventDefault();
    if (await post("/api/auth/login/mfa", { challenge, code })) window.location.replace(next);
  }
  async function forgot(e: React.FormEvent) {
    e.preventDefault();
    if (await post("/api/auth/request", { email })) setMode("sent");
  }

  return (
    <div className="authbox">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="authlogo" src="/brand/lasting-media-sm.png" alt="Lasting Media" />
      <p className="badge">Client Portal</p>
      <h1>{mode === "login" ? "Sign in" : mode === "mfa" ? "Two-factor sign-in" : "Reset your password"}</h1>
      {mode === "sent" ? (
        <>
          <p>If <strong>{email}</strong> has an account, an email with a link to set your password is on its way. The link works once.</p>
          <button onClick={() => setMode("login")}>Back to sign in</button>
        </>
      ) : mode === "mfa" ? (
        <form onSubmit={mfa} className="authform">
          <p className="badge" style={{ fontSize: 13 }}>Enter the 6-digit code from your authenticator app. Lost your phone? Use one of your backup codes.</p>
          <label className="field"><span>Code</span><input autoFocus required inputMode="text" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} /></label>
          {err && <span className="err" role="alert">{err}</span>}
          <button className="primary" disabled={busy}>{busy ? "Checking…" : "Sign in"}</button>
          <button type="button" className="linkbtn" onClick={() => { setErr(""); setMode("login"); setPassword(""); }}>Back</button>
        </form>
      ) : mode === "login" ? (
        <form onSubmit={login} className="authform">
          <label className="field"><span>Email</span><input type="email" required autoFocus autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label className="field"><span>Password</span><input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          {err && <span className="err" role="alert">{err}</span>}
          <button className="primary" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
          <button type="button" className="linkbtn" onClick={() => { setErr(""); setMode("forgot"); }}>Forgot password, or first time here?</button>
        </form>
      ) : (
        <form onSubmit={forgot} className="authform">
          <p className="badge">Enter your email and we'll send you a link to choose a password.</p>
          <label className="field"><span>Email</span><input type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          {err && <span className="err" role="alert">{err}</span>}
          <button className="primary" disabled={busy}>{busy ? "Sending…" : "Email me a link"}</button>
          <button type="button" className="linkbtn" onClick={() => { setErr(""); setMode("login"); }}>Back to sign in</button>
        </form>
      )}
      <a href="/help" className="linkbtn" style={{ textAlign: "center" }}>New here? Read the help guide</a>
    </div>
  );
}
