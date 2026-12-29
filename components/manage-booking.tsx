"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { ManageView } from "@/lib/studio/manage";
import { dollars } from "@/lib/studio/pricing";

const clock = (s: string) => { const h = Number(s.slice(11, 13)); return `${h % 12 || 12}:${s.slice(14, 16)} ${h < 12 ? "AM" : "PM"}`; };
const longDay = (d: string) => new Date(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
const shortDay = (d: string) => new Date(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
const STATUS: Record<string, { label: string; cls: string }> = { confirmed: { label: "Confirmed", cls: "s-approved" }, cancelled: { label: "Cancelled", cls: "s-on_hold" }, pending: { label: "Waiting for payment", cls: "s-in_review" }, abandoned: { label: "Not completed", cls: "s-on_hold" } };

// A customer's own booking: details, calendar links, and moving or cancelling it. The server decides what is allowed; this only shows it.
export default function ManageBooking({ token, view, initial }: { token: string; view: ManageView; initial?: "move" | "cancel" }) {
  const router = useRouter();
  const [mode, setMode] = useState<"view" | "pick">("view");
  const [slots, setSlots] = useState<string[] | null>(null);
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [askCancel, setAskCancel] = useState(false); // the on-screen "are you sure" step before a cancel
  const api = `/api/booking/${token}`;
  const st = STATUS[view.status] ?? STATUS.confirmed;
  const card = { background: "var(--panel)", borderRadius: 12, padding: 18, marginBottom: 16 } as const;
  // opened from a booking row on a listing: Move or Cancel starts straight away
  useEffect(() => {
    if (initial === "move" && view.canReschedule) openPicker();
    if (initial === "cancel" && view.status === "confirmed") setAskCancel(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function openPicker() {
    setMode("pick"); setSlots(null); setNotice(null);
    const r = await fetch(`${api}/slots`); const d = await r.json().catch(() => ({}));
    if (!r.ok) { setNotice({ ok: false, text: d.error ?? "Couldn't load times." }); setSlots([]); return; }
    setSlots(d.slots ?? []); setNext(d.nextAvailable ?? "");
  }
  async function move(startAt: string) {
    setBusy(true); setNotice(null);
    const r = await fetch(`${api}/reschedule`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ startAt }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setNotice({ ok: false, text: d.error ?? "Something went wrong. Please try again." }); if (r.status === 409) openPicker(); return; }
    setMode("view"); setNotice({ ok: true, text: "Your booking has been rescheduled. We've emailed you the new time." }); router.refresh();
  }
  async function cancel() {
    setAskCancel(false);
    setBusy(true); setNotice(null);
    const r = await fetch(`${api}/cancel`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setNotice({ ok: false, text: d.error ?? "Something went wrong. Please try again." }); return; }
    setNotice({ ok: true, text: d.refundedCents > 0 ? `Your booking has been cancelled and ${dollars(d.refundedCents)} refunded to your card. It can take 5 to 10 business days to appear.` : d.refundEligible ? "Your booking has been cancelled." : "Your booking has been cancelled. Under our cancellation policy it isn't eligible for a refund." });
    router.refresh();
  }

  const days = [...new Set((slots ?? []).map((s) => s.slice(0, 10)))];
  return (
    <div>
      {notice && <div role="status" className={notice.ok ? "badge" : "err"} style={{ display: "block", margin: "0 0 14px", fontSize: 14, padding: "10px 14px", borderRadius: 9, background: "var(--panel)" }}>{notice.text}</div>}

      {mode === "pick" ? (
        <div>
          <p><button className="linkbtn" onClick={() => setMode("view")}>&larr; Back</button></p>
          <h1 style={{ marginTop: 0 }}>Choose a new time</h1>
          <p className="badge">Your session is {view.hours} {view.hours === 1 ? "hour" : "hours"}. These are the times that fit.</p>
          {slots === null && <p className="badge">Loading available times…</p>}
          {slots && slots.length === 0 && <p className="badge">No openings in the next few weeks.{next && <> Next opening: <strong>{longDay(next)}</strong>. Please contact us to book it.</>}</p>}
          {days.map((d) => (
            <div key={d} style={{ marginBottom: 14 }}>
              <h4 style={{ margin: "0 0 6px" }}>{shortDay(d)}</h4>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {slots!.filter((s) => s.startsWith(d)).map((s) => <button key={s} disabled={busy} className={s === view.startAt ? "primary" : ""} onClick={() => move(s)}>{clock(s)}{s === view.startAt ? " (current)" : ""}</button>)}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <>
          <h1 style={{ marginBottom: 6 }}>{view.roomName}</h1>
          <p style={{ margin: "0 0 18px" }}><span className={`status-pill ${st.cls}`}>{st.label}</span></p>
          <div style={card}>
            <strong>{longDay(view.startAt.slice(0, 10))}</strong><br />
            {clock(view.startAt)} to {clock(view.endAt)} ({view.hours} {view.hours === 1 ? "hour" : "hours"})
            {view.studioAddress && <p className="badge" style={{ margin: "8px 0 0" }}>{view.studioAddress}</p>}
          </div>

          {view.waitingForPayment && <div style={card}><p style={{ margin: 0 }}>We're holding this time while your payment completes. If you've already paid, it can take a few seconds to confirm. Refresh this page in a moment.</p></div>}
          {view.status !== "pending" && (
            <div style={card}>
              <p style={{ margin: "0 0 4px" }}>Total {dollars(view.totalCents)}. Paid {dollars(view.paidCents)}{view.refundedCents > 0 ? `, refunded ${dollars(view.refundedCents)}` : ""}.</p>
              {view.balanceDueAt && <p className="badge" style={{ margin: 0 }}>The remaining {dollars(view.balanceCents)} is charged to your card when your session ends.</p>}
              {view.payments.length > 0 && (
                <ul style={{ listStyle: "none", padding: 0, margin: "10px 0 6px", display: "grid", gap: 6, fontSize: 14 }} aria-label="Payments">
                  {view.payments.map((p, i) => (
                    <li key={i} style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                      <span className={`status-pill ${p.status === "paid" ? "s-approved" : p.status === "unpaid" ? "s-in_review" : "s-on_hold"}`}>{p.status === "paid" ? "Paid" : p.status === "unpaid" ? "Unpaid" : "Processing"}</span>
                      <span>{p.label}</span><strong>{dollars(p.amountCents)}</strong>
                      {p.refundedCents > 0 && <span className="badge">refunded {dollars(p.refundedCents)}</span>}
                      {p.payUrl && <a className="btn-like primary" href={p.payUrl} target="_blank" rel="noopener noreferrer">Pay now</a>}
                    </li>
                  ))}
                </ul>
              )}
              {view.paymentNeeded && <p className="err" style={{ margin: "8px 0 0" }}>A payment on this booking couldn&apos;t be collected. Please check your email for a payment link.</p>}
            </div>
          )}

          {view.status === "confirmed" && (
            <div style={{ ...card, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              <a className="btn-like" href={view.googleCalendarUrl} target="_blank" rel="noopener noreferrer">Add to Google Calendar</a>
              <a className="btn-like" href={view.icsUrl}>Apple / Outlook (.ics)</a>
            </div>
          )}

          {view.canModify && (
            <div style={card}>
              <p className="badge" style={{ margin: "0 0 12px" }}>Free cancellation or rescheduling up to {view.cutoffHours} hours before your session.</p>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                {view.canReschedule && <button className="primary" disabled={busy} onClick={openPicker}>Reschedule</button>}
                {!askCancel && <button className="danger" disabled={busy} onClick={() => setAskCancel(true)}>Cancel booking</button>}
              </div>
              {askCancel && (
                <div role="alertdialog" aria-label="Confirm cancellation" style={{ marginTop: 14, padding: 14, borderRadius: 10, border: "1px solid #b42318", background: "var(--panel)" }}>
                  <p style={{ margin: "0 0 12px", fontWeight: 600 }}>Cancel this booking?</p>
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    <button className="danger" disabled={busy} onClick={cancel}>Yes, cancel booking</button>
                    <button disabled={busy} onClick={() => setAskCancel(false)}>Keep it</button>
                  </div>
                </div>
              )}
            </div>
          )}
          {view.reason && <p className="badge">{view.reason}</p>}
        </>
      )}
      <p style={{ margin: "26px 0 0" }}><a className="btn-like" href="/">Go to your dashboard</a></p>
    </div>
  );
}
