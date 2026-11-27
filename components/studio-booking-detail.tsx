"use client";
import { useCallback, useEffect, useState } from "react";
import type { BookingView } from "@/lib/studio/bookings";
import type { BookingDetail } from "@/lib/studio/detail";
import { dollars } from "@/lib/studio/pricing";

type ChargeView = { id: number; type: string; description: string; amountCents: number; status: string; refundedCents: number; paidVia: string; failureMessage: string; paymentLinkUrl: string | null; remindersSent: number };
type Loaded = BookingView & { detail: BookingDetail | null; charges: ChargeView[] };
const PILL: Record<string, string> = { succeeded: "s-approved", processing: "s-in_review", pending: "s-on_hold", failed: "s-in_review", cancelled: "s-on_hold" };
const when = (ms: number) => new Date(ms).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
const cents = (s: string) => Math.round(Number(s.replace(/[$,\s]/g, "")) * 100);

async function api(url: string, method: string, body?: object): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { ok: r.ok, data: await r.json().catch(() => ({})) };
}
const Row = ({ label, children }: { label: string; children: React.ReactNode }) => <><dt className="badge" style={{ margin: 0 }}>{label}</dt><dd style={{ margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{children}</dd></>;

// Everything about one booking for the team: the customer's details and answers, payments (with refund, void, resend and verify), cancelling with a
// refund choice, and the history log.
export default function BookingDetailPanel({ id, startCancel, onClose, onChanged }: { id: number; startCancel?: boolean; onClose: () => void; onChanged: (note: string) => void }) {
  const [b, setB] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false), [err, setErr] = useState(""), [note, setNote] = useState("");
  const [cancelling, setCancelling] = useState(!!startCancel), [refundChoice, setRefundChoice] = useState<"policy" | "full" | "none">("policy");
  const [refundFor, setRefundFor] = useState<number | null>(null), [refundAmount, setRefundAmount] = useState("");

  const load = useCallback(async () => {
    const r = await api(`/api/studio/bookings/${id}`, "GET");
    if (r.ok) setB(r.data as unknown as Loaded); else setErr((r.data.error as string) ?? "Could not load this booking");
  }, [id]);
  useEffect(() => { setB(null); setErr(""); setNote(""); load(); }, [load]);

  async function run(fn: () => Promise<{ ok: boolean; data: Record<string, unknown> }>, done: (d: Record<string, unknown>) => string) {
    setBusy(true); setErr(""); setNote("");
    const r = await fn();
    setBusy(false);
    if (!r.ok) { setErr((r.data.error as string) ?? "Something went wrong"); return false; }
    setNote(done(r.data)); await load(); onChanged(""); return true;
  }

  if (!b) return <div className="vrow" style={{ display: "block", marginTop: 10 }}>{err ? <span className="err" role="alert">{err}</span> : <span className="badge">Loading…</span>}</div>;
  const d = b.detail, live = b.status === "confirmed" || (b.status === "pending" && !b.holdExpired);
  const unconfirmed = b.charges.some((c) => c.status !== "succeeded" && c.status !== "cancelled");

  const refundCharge = async (c: ChargeView) => {
    const left = c.amountCents - c.refundedCents, amount = refundAmount.trim() ? cents(refundAmount) : left;
    if (!Number.isInteger(amount) || amount <= 0 || amount > left) { setErr(`Enter an amount up to ${dollars(left)}.`); return; }
    if (!confirm(`Refund ${dollars(amount)} to the customer's card?`)) return;
    if (await run(() => api(`/api/studio/charges/${c.id}`, "POST", { action: "refund", amountCents: amount }), () => `Refunded ${dollars(amount)}.`)) { setRefundFor(null); setRefundAmount(""); }
  };

  return (
    <div className="vrow" style={{ display: "block", marginTop: 10, padding: 16 }} aria-label="Booking details">
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
        <strong>Booking details <span className="badge">#{id}</span></strong>
        {note && <span className="badge" role="status">{note}</span>}
        {err && <span className="err" role="alert">{err}</span>}
        <span style={{ flex: 1 }} />
        <button onClick={onClose}>Close</button>
      </div>

      {d && (
        <dl style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "6px 16px", margin: "0 0 14px", fontSize: 13.5 }}>
          <Row label="Customer">{b.clientName}</Row>
          <Row label="Email"><a href={`mailto:${d.clientEmail}`}>{d.clientEmail}</a></Row>
          {d.clientPhone && <Row label="Phone">{d.clientPhone}</Row>}
          {d.showTitle && <Row label="Show or project">{d.showTitle}</Row>}
          {d.showDescription && <Row label="About it">{d.showDescription}</Row>}
          <Row label="People attending">{d.attendeeCount}</Row>
          {d.studioLook && <Row label="Studio look">{d.studioLook}</Row>}
          {d.shootType && <Row label="Shoot type">{d.shootType}</Row>}
          {d.deliverables && <Row label="Deliverables">{d.deliverables}</Row>}
          {d.notes && <Row label="Notes">{d.notes}</Row>}
          <Row label="Booked">{d.type === "walkin" ? "By the team (paid outside the app)" : "Online by the customer"}</Row>
          <Row label="Price">{dollars(b.amountDueCents)}{d.type === "public" && b.depositCents < b.amountDueCents ? `, deposit ${dollars(b.depositCents)}${d.balanceStatus === "pending" && d.balanceDueAt ? `, balance charged ${d.balanceDueAt.slice(0, 16).replace("T", " ")}` : `, balance ${d.balanceStatus.replace(/_/g, " ")}`}` : ""}</Row>
          {d.consent.at && <Row label="Card authorization">{when(d.consent.at)}{d.consent.ip ? `, from ${d.consent.ip}` : ""}{d.consent.version ? `, wording ${d.consent.version}` : ""}</Row>}
          {d.type === "public" && <Row label="Customer's private link"><a href={d.manageUrl} target="_blank" rel="noreferrer">{d.manageUrl}</a></Row>}
          {d.imported && Object.entries(d.imported).map(([k, v]) => <Row key={k} label={`From the old system: ${k.replace(/_/g, " ")}`}>{String(v)}</Row>)}
        </dl>
      )}

      <strong style={{ display: "block", margin: "6px 0" }}>Payments</strong>
      {b.charges.length === 0 && <span className="badge">No payments recorded{d?.type === "walkin" ? " (paid outside the app)" : ""}.</span>}
      <div style={{ display: "grid", gap: 8 }}>
        {b.charges.map((c) => {
          const left = c.amountCents - c.refundedCents, unpaid = c.status === "failed" || c.status === "pending";
          return (
            <div key={c.id} style={{ fontSize: 13 }}>
              <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <span className={`status-pill ${PILL[c.status] ?? "s-on_hold"}`}>{c.status === "succeeded" ? "Paid" : c.status === "failed" ? "Unpaid" : c.status}</span>
                <span>{c.description}</span><strong>{dollars(c.amountCents)}</strong>
                {c.refundedCents > 0 && <span className="badge">refunded {dollars(c.refundedCents)}</span>}
                {c.status === "failed" && <span className="badge">{c.failureMessage || "card problem"}; {c.remindersSent} reminders sent{c.paymentLinkUrl ? "" : "; no payment link yet"}</span>}
                <span style={{ flex: 1 }} />
                {c.status === "succeeded" && left > 0 && <button className="danger" disabled={busy} onClick={() => { setRefundFor(refundFor === c.id ? null : c.id); setRefundAmount(""); }}>Refund…</button>}
                {unpaid && b.status !== "cancelled" && b.status !== "abandoned" && <button disabled={busy} onClick={() => run(() => api(`/api/studio/charges/${c.id}`, "POST", { action: "resend_link" }), () => "Payment link emailed to the customer.")}>Email payment link</button>}
                {unpaid && <button disabled={busy} onClick={() => { if (confirm("Stop chasing this unpaid charge?")) run(() => api(`/api/studio/charges/${c.id}`, "POST", { action: "void" }), () => "Voided."); }}>Void</button>}
              </div>
              {refundFor === c.id && (
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 6 }}>
                  <span className="badge">Amount to refund (up to {dollars(left)})</span>
                  <input aria-label="Refund amount in dollars" inputMode="decimal" placeholder={(left / 100).toFixed(2)} value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} style={{ width: 110 }} />
                  <button className="danger" disabled={busy} onClick={() => refundCharge(c)}>Refund</button>
                  <span className="badge">Leave blank to refund all of it.</span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "14px 0 0" }}>
        {b.status === "confirmed" && d?.clientEmail && <button disabled={busy} onClick={() => run(() => api(`/api/studio/bookings/${id}`, "PATCH", { action: "resend_confirmation" }), (r) => `Confirmation re-sent to ${String(r.sentTo ?? "the customer")}.`)}>Re-send confirmation email</button>}
        {unconfirmed && d?.type === "public" && <button disabled={busy} onClick={() => run(() => api(`/api/studio/bookings/${id}`, "PATCH", { action: "verify_payment" }), (r) => ((r.result as { notes?: string[] })?.notes ?? ["Checked."]).join(" "))}>Check payment with Stripe</button>}
        {live && !cancelling && <button className="danger" disabled={busy} onClick={() => setCancelling(true)}>Cancel booking…</button>}
      </div>

      {cancelling && live && (
        <fieldset style={{ border: "1px solid var(--line-2)", borderRadius: 10, padding: 12, margin: "12px 0 0" }}>
          <legend className="badge" style={{ padding: "0 6px" }}>Cancel this booking</legend>
          <div style={{ display: "grid", gap: 6, fontSize: 13.5 }}>
            <label style={{ display: "flex", gap: 8 }}><input type="radio" name="refund" checked={refundChoice === "policy"} onChange={() => setRefundChoice("policy")} /> Refund only if the cancellation policy allows it (the default)</label>
            <label style={{ display: "flex", gap: 8 }}><input type="radio" name="refund" checked={refundChoice === "full"} onChange={() => setRefundChoice("full")} /> Refund what was paid for the session, even if it is too late for the policy</label>
            <label style={{ display: "flex", gap: 8 }}><input type="radio" name="refund" checked={refundChoice === "none"} onChange={() => setRefundChoice("none")} /> Do not refund anything</label>
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button className="danger" disabled={busy} onClick={() => { if (!confirm(`Cancel ${b.clientName}'s booking?`)) return; run(() => api(`/api/studio/bookings/${id}`, "PATCH", { action: "cancel", ...(refundChoice === "full" ? { forceRefund: true } : refundChoice === "none" ? { forceRefund: false } : {}) }), (r) => { const x = r.result as { refundedCents: number; refundErrors: string[] }; return x.refundErrors?.length ? `Cancelled, but a refund failed: ${x.refundErrors.join("; ")}. Refund it by hand in Stripe.` : x.refundedCents ? `Cancelled and refunded ${dollars(x.refundedCents)}.` : "Cancelled. No refund was made."; }); }}>Cancel the booking</button>
            <button disabled={busy} onClick={() => setCancelling(false)}>Keep it</button>
          </div>
        </fieldset>
      )}

      {d && d.history.length > 0 && (
        <details style={{ marginTop: 14 }}>
          <summary style={{ cursor: "pointer" }}><strong>History</strong> <span className="badge">({d.history.length})</span></summary>
          <ul style={{ listStyle: "none", padding: 0, margin: "8px 0 0", display: "grid", gap: 4, fontSize: 13 }}>
            {d.history.map((h, i) => <li key={i}><span className="badge">{when(h.at)}</span> <strong>{h.event}</strong>{h.actor ? <span className="badge"> by {h.actor}</span> : null}{h.summary ? <span className="badge">: {h.summary}</span> : null}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}
