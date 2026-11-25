"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

type Setup = { secret: string; qr: string };

// Turn on / off sign-in with an authenticator app (Google Authenticator, 1Password, Authy...).
export default function TwoFactor({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState("");
  const [pw, setPw] = useState("");
  const [off, setOff] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function call(url: string, body?: object) {
    setBusy(true); setErr("");
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(d.error ?? "Something went wrong"); return null; }
    return d;
  }
  async function begin() { const d = await call("/api/auth/2fa/setup"); if (d) { setSetup(d); setCode(""); } }
  async function turnOn() { const d = await call("/api/auth/2fa/enable", { code }); if (d) { setCodes(d.backupCodes); setSetup(null); router.refresh(); } }
  async function turnOff() { const d = await call("/api/auth/2fa/disable", { password: pw, code }); if (d) { setOff(false); setPw(""); setCode(""); router.refresh(); } }

  if (codes) return (
    <div style={{ display: "grid", gap: 10, maxWidth: 420 }}>
      <b>Two-factor sign-in is on.</b>
      <p className="badge" style={{ fontSize: 13 }}>Save these backup codes somewhere safe, such as a password manager. Each works once if you lose your phone. <b>They won&apos;t be shown again.</b></p>
      <pre className="codes">{codes.join("\n")}</pre>
      <div className="row" style={{ gap: 8 }}>
        <button onClick={() => navigator.clipboard?.writeText(codes.join("\n"))}>Copy</button>
        <button className="primary" onClick={() => setCodes(null)}>I&apos;ve saved them</button>
      </div>
    </div>
  );
  if (setup) return (
    <div style={{ display: "grid", gap: 12, maxWidth: 420 }}>
      <p className="badge" style={{ fontSize: 13 }}>1. Open your authenticator app and scan this code (or type the key in by hand).</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={setup.qr} alt="Two-factor setup QR code" width={220} height={220} style={{ background: "#fff", borderRadius: 10, padding: 6 }} />
      <code style={{ fontSize: 13, letterSpacing: "0.08em", wordBreak: "break-all" }}>{setup.secret}</code>
      <p className="badge" style={{ fontSize: 13 }}>2. Type the 6-digit code it shows to finish.</p>
      <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); turnOn(); }}>
        <input inputMode="numeric" autoComplete="one-time-code" placeholder="123456" value={code} onChange={(e) => setCode(e.target.value)} style={{ maxWidth: 150 }} aria-label="6-digit code" />
        <button className="primary" disabled={busy || code.replace(/\s/g, "").length < 6}>Turn on</button>
        <button type="button" onClick={() => { setSetup(null); setErr(""); }}>Cancel</button>
      </form>
      {err && <span className="err" role="alert">{err}</span>}
    </div>
  );
  if (enabled) return (
    <div style={{ display: "grid", gap: 10, maxWidth: 380 }}>
      <span>✓ <b>On.</b> You&apos;ll be asked for a code from your authenticator app each time you sign in.</span>
      {!off ? <div><button onClick={() => { setOff(true); setErr(""); }}>Turn off…</button></div> : (
        <form className="authform" onSubmit={(e) => { e.preventDefault(); turnOff(); }}>
          <label className="field"><span>Your password</span><input type="password" required autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
          <label className="field"><span>A current code (or a backup code)</span><input required autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} /></label>
          {err && <span className="err" role="alert">{err}</span>}
          <div className="row" style={{ gap: 8 }}><button className="primary" disabled={busy}>Turn off</button><button type="button" onClick={() => { setOff(false); setErr(""); }}>Cancel</button></div>
        </form>
      )}
    </div>
  );
  return (
    <div style={{ display: "grid", gap: 10, maxWidth: 420 }}>
      <p className="badge" style={{ fontSize: 13, margin: 0 }}>Adds a second step when you sign in: a 6-digit code from an app on your phone. It protects your account even if your password leaks.</p>
      <div><button onClick={begin} disabled={busy}>Set up two-factor sign-in</button></div>
      {err && <span className="err" role="alert">{err}</span>}
    </div>
  );
}
