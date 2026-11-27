"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { Readiness } from "@/lib/studio/readiness";

export type LookView = { slot: number; label: string; imageUrl: string | null };
export type EmailDetails = { notifyEmails: string; escalationEmails: string; fromName: string; replyTo: string; redirectUrl: string; consentVersion: string };

function useSave() {
  const router = useRouter();
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [note, setNote] = useState("");
  const run = async (fn: () => Promise<Response>, saved = "Saved") => {
    setBusy(true); setErr(""); setNote("");
    const r = await fn();
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr((d.error as string) ?? "Something went wrong"); return false; }
    setNote(saved); router.refresh(); return true;
  };
  return { busy, err, note, run };
}
const Msg = ({ err, note }: { err: string; note: string }) => <>{note && <span className="badge" role="status">{note}</span>}{err && <span className="err" role="alert">{err}</span>}</>;

// Is the studio ready for customers? Problems stop online booking; tips are worth doing.
export function ReadinessCard({ r }: { r: Readiness }) {
  const problems = r.checks.filter((c) => c.level === "problem"), tips = r.checks.filter((c) => c.level === "tip");
  return (
    <section className="csec">
      <div className="csec-head"><h2 className="csec-name">Ready for customers?</h2><span className={`status-pill ${r.ready ? "s-approved" : "s-in_review"}`}>{r.ready ? "Ready" : `${problems.length} ${problems.length === 1 ? "problem" : "problems"}`}</span></div>
      <div className="vrow" style={{ display: "block", padding: 16, maxWidth: 860 }}>
        {r.ready && <p style={{ margin: "0 0 8px" }}>Customers can book online. Nothing is blocking it.</p>}
        {problems.length > 0 && <ul style={{ margin: "0 0 10px", paddingLeft: 18, display: "grid", gap: 4 }}>{problems.map((c, i) => <li key={i} className="err">{c.text}</li>)}</ul>}
        {tips.length > 0 && <><span className="badge">Worth doing:</span><ul style={{ margin: "4px 0 0", paddingLeft: 18, display: "grid", gap: 4, fontSize: 13.5 }}>{tips.map((c, i) => <li key={i}>{c.text}</li>)}</ul></>}
        <p className="badge" style={{ margin: "10px 0 0" }}>Scheduled jobs (reminders, balance charges, calendar sync) last ran: {r.lastTickAt ? new Date(r.lastTickAt).toLocaleString() : "never"}.</p>
      </div>
    </section>
  );
}

// Who gets studio email, what customers see it come from, where replies go, and the link customers land on after paying.
export function EmailLinksCard({ d }: { d: EmailDetails }) {
  const [s, setS] = useState(d);
  const { busy, err, note, run } = useSave();
  const field = (k: keyof EmailDetails, label: string, help: string, ph = "") => <label className="field" style={{ flex: "1 1 300px" }}><span>{label}</span><input value={s[k]} placeholder={ph} onChange={(e) => setS({ ...s, [k]: e.target.value })} /><span className="badge">{help}</span></label>;
  return (
    <section className="csec">
      <div className="csec-head"><h2 className="csec-name">Email and links</h2></div>
      <form className="vrow" style={{ display: "block", padding: 16, maxWidth: 860 }} onSubmit={(e) => { e.preventDefault(); run(() => fetch("/api/studio/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(s) })); }}>
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
          {field("notifyEmails", "Studio inbox", "New bookings, payment problems and other studio email go here (up to 8 addresses, separated by commas). Empty means every admin.", "studio@yourdomain.com")}
          {field("escalationEmails", "Escalation address", "Told when a charge is still unpaid after every reminder. Empty means the studio inbox.", "manager@yourdomain.com")}
        </div>
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 12 }}>
          {field("replyTo", "Reply-to address", "Where a customer's reply to any studio email goes.", "hello@yourdomain.com")}
          {field("fromName", "Sender name", "The name customers see mail from. The sending address itself is set on the server (MAIL_FROM).", "Lasting Media Studio")}
        </div>
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 12 }}>
          {field("redirectUrl", "After booking, send customers to", "A full https:// link. Empty keeps them on the confirmation page.", "https://yourdomain.com/thank-you")}
          {field("consentVersion", "Card authorization wording version", "Saved with each booking's card authorization. Change it whenever the authorization wording or your rates change. Blank uses 2026-10-20.", "2026-10-20")}
        </div>
        <div style={{ marginTop: 12, display: "flex", gap: 10, alignItems: "center" }}><button className="primary" disabled={busy}>Save</button><Msg err={err} note={note} /></div>
      </form>
    </section>
  );
}

// Up to three looks of the studio; customers pick one when booking. A look needs both a name and a photo to be offered.
export function LooksCard({ looks }: { looks: LookView[] }) {
  return (
    <section className="csec">
      <div className="csec-head"><h2 className="csec-name">Studio looks</h2><span className="badge">Optional. Up to three. Customers choose one when they book, and it appears on the booking and the calendar event.</span></div>
      <div style={{ display: "grid", gap: 10, maxWidth: 860 }}>{looks.map((l) => <LookRow key={`${l.slot}-${l.imageUrl ?? ""}`} look={l} />)}</div>
    </section>
  );
}
function LookRow({ look }: { look: LookView }) {
  const [label, setLabel] = useState(look.label);
  const pick = useRef<HTMLInputElement>(null);
  const { busy, err, note, run } = useSave();
  const save = (file?: File) => { const fd = new FormData(); fd.set("label", label); if (file) fd.set("file", file); return run(() => fetch(`/api/studio/looks/${look.slot}`, { method: "POST", body: fd })); };
  const offered = !!look.label && !!look.imageUrl;
  return (
    <div className="vrow" style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap", padding: 14 }}>
      <div style={{ width: 120, height: 90, borderRadius: 8, background: "var(--panel-3)", overflow: "hidden", display: "grid", placeItems: "center", flex: "none" }}>
        {look.imageUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={look.imageUrl.replace("/api/book/look/", "/api/book/look/")} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <span className="badge">No photo</span>}
      </div>
      <div style={{ flex: "1 1 240px", display: "grid", gap: 8 }}>
        <label className="field"><span>Look {look.slot + 1} name</span><input value={label} maxLength={60} placeholder="e.g. Modern lounge" onChange={(e) => setLabel(e.target.value)} /></label>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <button type="button" disabled={busy} onClick={() => pick.current?.click()}>{look.imageUrl ? "Replace photo" : "Upload photo"}</button>
          <button type="button" className="primary" disabled={busy || label === look.label} onClick={() => save()}>Save name</button>
          {(look.label || look.imageUrl) && <button type="button" className="danger" disabled={busy} onClick={() => { if (confirm("Remove this look?")) run(() => fetch(`/api/studio/looks/${look.slot}`, { method: "DELETE" }), "Removed"); }}>Remove</button>}
          <span className={`status-pill ${offered ? "s-approved" : "s-on_hold"}`}>{offered ? "Offered to customers" : "Needs a name and a photo"}</span>
          <Msg err={err} note={note} />
        </div>
        <input ref={pick} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) save(f); if (pick.current) pick.current.value = ""; }} />
      </div>
    </div>
  );
}
