"use client";
import { useState } from "react";

const Icon = ({ d }: { d: React.ReactNode }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{d}</svg>
);

export default function LoginForm({ next }: { next: string }) {
  const [mode, setMode] = useState<"login" | "forgot" | "signup" | "sent" | "mfa">("login");
  const [challenge, setChallenge] = useState("");
  const [code, setCode] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [sentFrom, setSentFrom] = useState<"forgot" | "signup">("forgot");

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
    if (await post("/api/auth/request", { email })) { setSentFrom(mode === "signup" ? "signup" : "forgot"); setMode("sent"); }
  }

  const heading = mode === "login" ? "Welcome back" : mode === "mfa" ? "Two-factor sign-in" : mode === "sent" ? "Check your email" : mode === "signup" ? "Create your account" : "Reset your password";
  const sub = mode === "login" ? "Sign in with your email address and password to continue." : mode === "mfa" ? "Enter the code from your authenticator app." : mode === "sent" ? "" : mode === "signup" ? "Use the email address your Lasting Media contact invited you with. We'll email you a link to choose a password." : "Enter your email and we'll send you a link to choose a password.";

  return (
    <div className="authbox">
          <div>
            <h1>{heading}</h1>
            {sub && <p className="lsub">{sub}</p>}
          </div>
          {mode === "sent" ? (
            <>
              {sentFrom === "signup" ? (
                <p className="lsub">If <strong>{email}</strong> was invited to the Lasting Media portal, an email with a link to set your password is on its way. The link works once. If you weren't invited, ask your Lasting Media contact to add you.</p>
              ) : (
                <p className="lsub">If <strong>{email}</strong> has an account, an email with a link to set your password is on its way. The link works once.</p>
              )}
              <button className="primary" style={{ width: "100%" }} onClick={() => setMode("login")}>Back to sign in</button>
            </>
          ) : mode === "mfa" ? (
            <form onSubmit={mfa} className="authform">
              <label className="field"><span>Code</span><input autoFocus required inputMode="text" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} /></label>
              <p className="lsub" style={{ fontSize: 13 }}>Lost your phone? Use one of your backup codes.</p>
              {err && <span className="err" role="alert">{err}</span>}
              <button className="primary" style={{ width: "100%" }} disabled={busy}>{busy ? "Checking…" : "Sign in"}</button>
              <button type="button" className="linkbtn" onClick={() => { setErr(""); setMode("login"); setPassword(""); }}>Back</button>
            </form>
          ) : mode === "login" ? (
            <form onSubmit={login} className="authform">
              <label className="field"><span>Email address</span>
                <span className="lin"><Icon d={<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></>} />
                  <input type="email" required autoFocus autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></span>
              </label>
              <label className="field"><span>Password</span>
                <span className="lin"><Icon d={<><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></>} />
                  <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></span>
              </label>
              {err && <span className="err" role="alert">{err}</span>}
              <button className="primary" style={{ width: "100%" }} disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
              <div className="lrow">
                <button type="button" className="linkbtn" onClick={() => { setErr(""); setMode("forgot"); }}>Forgot password?</button>
                <button type="button" className="linkbtn" onClick={() => { setErr(""); setMode("signup"); }}>New here? Create an account</button>
              </div>
            </form>
          ) : (
            <form onSubmit={forgot} className="authform">
              <label className="field"><span>Email address</span>
                <span className="lin"><Icon d={<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></>} />
                  <input type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></span>
              </label>
              {err && <span className="err" role="alert">{err}</span>}
              <button className="primary" style={{ width: "100%" }} disabled={busy}>{busy ? "Sending…" : mode === "signup" ? "Email me my link" : "Email me a link"}</button>
              <button type="button" className="linkbtn" onClick={() => { setErr(""); setMode("login"); }}>Back to sign in</button>
            </form>
          )}
    </div>
  );
}
