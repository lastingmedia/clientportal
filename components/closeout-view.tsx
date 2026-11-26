"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { dollars } from "@/lib/studio/pricing";

type Item = { kind: string; name: string; qty: number; unit_cents: number; amount_cents: number };
type Built = { items: Item[]; totalCents: number; overtime: { minutesPast: number; hoursTotal: number; hoursAlready: number; hoursNew: number } };
type Addon = { id: number; name: string; description: string; priceCents: number };
type Charge = { id: number; type: string; description: string; amountCents: number; status: string; createdBy: string | null };
const TYPE: Record<string, string> = { deposit: "Deposit", full: "Session (paid in full)", balance: "Remaining balance", overage: "Overtime & extras", addon: "Add-ons", custom: "Additional charge" };
const PILL: Record<string, string> = { succeeded: "s-approved", processing: "s-in_review", pending: "s-on_hold", failed: "s-in_review", cancelled: "s-on_hold" };
const clock = (s: string) => { const h = Number(s.slice(11, 13)); return `${h % 12 || 12}:${s.slice(14, 16)} ${h < 12 ? "AM" : "PM"}`; };
const day = (s: string) => new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10))).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });

// Close out one session: add overtime, add-ons or a custom line, review exactly what will be charged, then charge the card on file.
// What is charged is what was previewed: the preview is kept on the server and "Charge card" sends only its token.
export default function CloseoutView({ id, booking, charges, addons, overtime, blocked, sanityCents }: {
  id: number; booking: { clientName: string; roomName: string; startAt: string; endAt: string; engineerName: string | null; showTitle: string; attendeeCount: number; notes: string; paymentFlag: string };
  charges: Charge[]; addons: Addon[]; overtime: { rateCents: number; thresholdMinutes: number; alreadyHours: number }; blocked: string; sanityCents: number;
}) {
  const router = useRouter();
  const [actual, setActual] = useState("");
  const [qty, setQty] = useState<Record<number, number>>({});
  const [desc, setDesc] = useState("");
  const [amount, setAmount] = useState("");
  const [preview, setPreview] = useState<{ token: string | null; built: Built; needsConfirmation: boolean } | null>(null);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const base = `/api/studio/sessions/${id}`;

  async function review(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(""); setResult(null);
    const r = await fetch(`${base}/preview`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actualEnd: actual, addons: Object.fromEntries(Object.entries(qty).filter(([, n]) => n > 0)), customDescription: desc, customAmount: amount }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(d.error ?? "Something went wrong"); return; }
    setPreview(d); setConfirm("");
  }
  async function charge() {
    if (!preview?.token) return;
    setBusy(true); setErr("");
    const r = await fetch(`${base}/charge`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: preview.token, ...(preview.needsConfirmation ? { confirmTotalCents: Math.round(Number(confirm.replace(/[$,\s]/g, "")) * 100) } : {}) }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(d.error ?? "Something went wrong"); if (d.code !== "confirm_total") setPreview(null); return; }
    setResult({ ok: d.ok, text: d.message }); setPreview(null); setActual(""); setQty({}); setDesc(""); setAmount(""); router.refresh();
  }

  const field = { fontSize: 16 } as const; // big enough to tap on a phone
  return (
    <div style={{ maxWidth: 560 }}>
      <h1 style={{ marginBottom: 2 }}>{booking.clientName}</h1>
      <p className="badge" style={{ margin: "0 0 4px" }}>{booking.roomName}, {day(booking.startAt)}, {clock(booking.startAt)} to {clock(booking.endAt)}{booking.engineerName ? `, ${booking.engineerName}` : ""}</p>
      {booking.paymentFlag && <div className="banner" style={{ borderRadius: 9, border: "1px solid rgba(245,165,36,0.35)", margin: "10px 0" }}>{booking.paymentFlag === "balance_unpaid" ? "Balance unpaid: the remaining balance for this session could not be charged. The customer has a payment link. Check with the studio manager before starting if they haven't already decided." : "A charge on this session is unpaid. The customer has a payment link."}</div>}
      {(booking.showTitle || booking.notes) && <div className="vrow" style={{ display: "block", margin: "10px 0" }}>{booking.showTitle && <strong>{booking.showTitle}</strong>}{booking.attendeeCount > 1 && <span className="badge"> ({booking.attendeeCount} attendees)</span>}{booking.notes && <p className="badge" style={{ margin: "6px 0 0", whiteSpace: "pre-wrap" }}>{booking.notes}</p>}</div>}

      {charges.length > 0 && (
        <section className="csec"><div className="csec-head"><h2 className="csec-name" style={{ fontSize: 15 }}>Charges</h2></div>
          <div style={{ display: "grid", gap: 6 }}>{charges.map((c) => (
            <div key={c.id} className="vrow" style={{ marginBottom: 0, gap: 8, flexWrap: "wrap" }}>
              <span style={{ minWidth: 0 }}><strong>{TYPE[c.type] ?? c.type}</strong><br /><span className="badge">{c.description}{c.createdBy ? `, by ${c.createdBy}` : ""}</span></span>
              <span><strong>{dollars(c.amountCents)}</strong> <span className={`status-pill ${PILL[c.status] ?? "s-on_hold"}`}>{c.status === "succeeded" ? "Paid" : c.status === "failed" ? "Unpaid" : c.status}</span></span>
            </div>))}</div></section>
      )}

      {result && <div className={result.ok ? "badge" : "err"} role="status" style={{ display: "block", margin: "0 0 14px", fontSize: 14 }}>{result.text}</div>}
      {blocked ? <div className="vrow" style={{ display: "block" }}><p style={{ margin: 0 }}>{blocked}</p></div> : preview ? (
        <section className="csec">
          <div className="csec-head"><h2 className="csec-name" style={{ fontSize: 15 }}>Review before charging</h2></div>
          {preview.built.items.length === 0 ? (
            <>
              <p className="badge">Nothing to charge.{preview.built.overtime.hoursTotal > 0 && preview.built.overtime.hoursNew === 0 ? " The overtime for that end time has already been charged." : ""}</p>
              <button onClick={() => setPreview(null)}>Back</button>
            </>
          ) : (
            <>
              <div style={{ display: "grid", gap: 6, marginBottom: 12 }}>
                {preview.built.items.map((i, n) => <div key={n} className="vrow" style={{ marginBottom: 0 }}><span>{i.name}{i.qty > 1 && <span className="badge"> x {i.qty} @ {dollars(i.unit_cents)}</span>}{i.kind === "overtime" && i.qty === 1 && <span className="badge"> x 1 hr</span>}</span><strong>{dollars(i.amount_cents)}</strong></div>)}
                <div className="vrow" style={{ marginBottom: 0, fontSize: 15 }}><strong>Total</strong><strong>{dollars(preview.built.totalCents)}</strong></div>
              </div>
              {preview.needsConfirmation && <label className="field" style={{ marginBottom: 12 }}><span>This is over {dollars(sanityCents)}. Re-enter the total to confirm it isn&apos;t a typo:</span><input style={field} inputMode="decimal" autoComplete="off" placeholder="0.00" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></label>}
              {err && <span className="err" role="alert" style={{ display: "block", marginBottom: 10 }}>{err}</span>}
              <button className="primary" style={{ width: "100%", padding: "14px", fontSize: 16 }} disabled={busy || (preview.needsConfirmation && !confirm.trim())} onClick={charge}>{busy ? "Charging…" : `Charge card ${dollars(preview.built.totalCents)}`}</button>
              <p style={{ textAlign: "center" }}><button className="linkbtn" onClick={() => setPreview(null)}>Edit</button></p>
            </>
          )}
        </section>
      ) : (
        <form onSubmit={review}>
          <h2 className="csec-name" style={{ fontSize: 15, margin: "0 0 10px" }}>Add charges</h2>
          <fieldset className="vrow" style={{ display: "block", border: 0, marginBottom: 12 }}>
            <legend className="badge" style={{ padding: 0 }}>Overtime</legend>
            <label className="field"><span>Actual end time (booked end: {clock(booking.endAt)})</span><input style={field} type="time" step={60} value={actual} onChange={(e) => setActual(e.target.value)} /></label>
            <span className="badge">Leave blank for a mid-session charge. Overtime is {dollars(overtime.rateCents)}/hr, charged once a session runs {overtime.thresholdMinutes}+ minutes into an hour past the booked end.{overtime.alreadyHours ? ` ${overtime.alreadyHours} overtime ${overtime.alreadyHours === 1 ? "hour is" : "hours are"} already charged; only extra hours are added.` : ""}</span>
          </fieldset>
          {addons.length > 0 && (
            <fieldset className="vrow" style={{ display: "block", border: 0, marginBottom: 12 }}>
              <legend className="badge" style={{ padding: 0 }}>Add-ons</legend>
              {addons.map((a) => (
                <div key={a.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "8px 0" }}>
                  <label htmlFor={`addon-${a.id}`}><strong>{a.name}</strong><br /><span className="badge">{dollars(a.priceCents)}{a.description ? `, ${a.description}` : ""}</span></label>
                  <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                    <button type="button" aria-label={`Fewer ${a.name}`} onClick={() => setQty({ ...qty, [a.id]: Math.max(0, (qty[a.id] ?? 0) - 1) })}>&minus;</button>
                    <input id={`addon-${a.id}`} style={{ ...field, width: 56, textAlign: "center" }} inputMode="numeric" value={qty[a.id] ?? 0} onChange={(e) => setQty({ ...qty, [a.id]: Math.min(99, Math.max(0, Number(e.target.value.replace(/\D/g, "")) || 0)) })} />
                    <button type="button" aria-label={`More ${a.name}`} onClick={() => setQty({ ...qty, [a.id]: Math.min(99, (qty[a.id] ?? 0) + 1) })}>+</button>
                  </span>
                </div>))}
            </fieldset>
          )}
          <fieldset className="vrow" style={{ display: "block", border: 0, marginBottom: 12 }}>
            <legend className="badge" style={{ padding: 0 }}>Custom line (optional)</legend>
            <label className="field"><span>Description</span><input style={field} maxLength={120} value={desc} onChange={(e) => setDesc(e.target.value)} /></label>
            <label className="field" style={{ marginTop: 8 }}><span>Amount ($)</span><input style={field} inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
          </fieldset>
          {err && <span className="err" role="alert" style={{ display: "block", marginBottom: 10 }}>{err}</span>}
          <button className="primary" style={{ width: "100%", padding: "14px", fontSize: 16 }} disabled={busy}>Review charges</button>
        </form>
      )}
    </div>
  );
}
