"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { BookingView } from "@/lib/studio/bookings";
import type { Engineer, Room } from "@/lib/studio/setup";
import { amountFor, dollars } from "@/lib/studio/pricing";
import { addMinutes } from "@/lib/studio/time";
import { Icon } from "./icons";

const day = (iso: string) => { const [y, m, d] = iso.slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric", year: "numeric" }); };
const clock = (s: string) => { const [h, m] = [Number(s.slice(11, 13)), s.slice(14, 16)]; return `${h % 12 || 12}:${m} ${h < 12 ? "AM" : "PM"}`; };
const hours = (min: number) => `${Math.floor(min / 60) ? `${Math.floor(min / 60)} hr` : ""}${Math.floor(min / 60) && min % 60 ? " " : ""}${min % 60 ? `${min % 60} min` : ""}`;
const DURATIONS = Array.from({ length: 24 }, (_, i) => (i + 1) * 30);
const STATUS: Record<string, { label: string; cls: string }> = { confirmed: { label: "Confirmed", cls: "s-approved" }, pending: { label: "Holding", cls: "s-in_review" }, cancelled: { label: "Cancelled", cls: "s-on_hold" }, abandoned: { label: "Abandoned", cls: "s-on_hold" } };
type ChargeView = { id: number; type: string; description: string; amountCents: number; status: string; refundedCents: number; paidVia: string; failureMessage: string; paymentLinkUrl: string | null; remindersSent: number };
const CHARGE_PILL: Record<string, string> = { succeeded: "s-approved", processing: "s-in_review", pending: "s-on_hold", failed: "s-in_review", cancelled: "s-on_hold" };
const rates = (r: Room) => ({ hourly_rate_cents: r.hourlyRateCents, half_day_rate_cents: r.halfDayRateCents, full_day_rate_cents: r.fullDayRateCents });

// The studio calendar for the team: upcoming bookings, a form to add one, and the actions on each (move, change engineer, cancel).
export default function StudioView({ rooms, engineers, bookings, clients, showClosed, past = false, timezone, googleConnected }: { rooms: Room[]; engineers: Engineer[]; bookings: BookingView[]; clients: { id: string; name: string }[]; showClosed: boolean; past?: boolean; timezone: string; googleConnected: boolean }) {
  const router = useRouter();
  const activeRooms = rooms.filter((r) => r.active);
  const [roomFilter, setRoomFilter] = useState(0);
  const [adding, setAdding] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<{ id: number; what: "move" | "engineer" | "payments" } | null>(null);
  const [charges, setCharges] = useState<ChargeView[] | null>(null);
  const [move, setMove] = useState("");
  const [free, setFree] = useState<number[]>([]);

  async function call(url: string, method: string, body: object): Promise<{ ok: boolean; data: Record<string, unknown> }> {
    setBusy(true); setErr(""); setMsg("");
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr((data.error as string) ?? "Something went wrong"); return { ok: false, data }; }
    router.refresh();
    return { ok: true, data };
  }

  const shown = bookings.filter((b) => !roomFilter || b.roomId === roomFilter);
  const days = [...new Set(shown.map((b) => b.startAt.slice(0, 10)))].sort((a, b) => (past ? b.localeCompare(a) : a.localeCompare(b))); // past: newest first
  const go = (p: boolean, c: boolean) => router.push(`/studio${p || c ? "?" : ""}${[p ? "when=past" : "", c ? "closed=1" : ""].filter(Boolean).join("&")}`);
  const noSetup = activeRooms.length === 0 || engineers.filter((e) => e.active).length === 0;

  async function openEngineer(id: number) {
    setOpen({ id, what: "engineer" }); setFree([]);
    const r = await fetch(`/api/studio/bookings/${id}`); const d = await r.json().catch(() => ({}));
    setFree(Array.isArray(d.freeEngineerIds) ? d.freeEngineerIds : []);
  }

  async function openPayments(id: number) {
    setOpen({ id, what: "payments" }); setCharges(null);
    const r = await fetch(`/api/studio/bookings/${id}`); const d = await r.json().catch(() => ({}));
    setCharges(Array.isArray(d.charges) ? d.charges : []);
  }
  async function chargeAction(bookingId: number, c: ChargeView, action: "refund" | "void") {
    const what = action === "refund" ? `Refund ${dollars(c.amountCents - c.refundedCents)} to the customer's card?` : "Stop chasing this unpaid charge?";
    if (!confirm(what)) return;
    const r = await call(`/api/studio/charges/${c.id}`, "POST", { action });
    if (r.ok) { setMsg(action === "refund" ? "Refunded." : "Voided."); openPayments(bookingId); }
  }

  return (
    <>
      <div className="client-head">
        <div><h1>Studio</h1><p className="badge" style={{ margin: "4px 0 0" }}>Times are studio time ({timezone.replace("_", " ")}).</p></div>
        <span className="spacer" />
        <Link href="/studio/today" className="btn-like btn-ico">Today&apos;s sessions</Link>
        <Link href="/studio/setup" className="btn-like btn-ico"><Icon name="settings" size={16} />Set up studios</Link>
        <button className="primary btn-ico" disabled={noSetup} onClick={() => setAdding((v) => !v)}><Icon name="plus" size={16} />New booking</button>
      </div>

      {noSetup && <div className="banner" style={{ borderRadius: 9, border: "1px solid rgba(245,165,36,0.35)", margin: "0 0 18px" }}>To take bookings you need at least one active studio (with weekly hours) and one active engineer. <Link href="/studio/setup">Set them up</Link></div>}
      {adding && !noSetup && <NewBooking rooms={activeRooms} engineers={engineers.filter((e) => e.active)} clients={clients} onDone={(note) => { setAdding(false); setMsg(note); router.refresh(); }} />}

      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", margin: "0 0 14px" }}>
        <select aria-label="Studio" value={roomFilter} onChange={(e) => setRoomFilter(Number(e.target.value))}>
          <option value={0}>All studios</option>
          {activeRooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
        <select aria-label="Period" value={past ? "past" : "upcoming"} onChange={(e) => go(e.target.value === "past", showClosed)}>
          <option value="upcoming">Upcoming</option>
          <option value="past">Past 12 months</option>
        </select>
        <label style={{ fontSize: 13, display: "inline-flex", gap: 6, alignItems: "center" }}>
          <input type="checkbox" checked={showClosed} onChange={(e) => go(past, e.target.checked)} /> Show cancelled and abandoned
        </label>
        {msg && <span className="badge" role="status">{msg}</span>}
        {err && <span className="err" role="alert">{err}</span>}
      </div>

      {days.length === 0 && <p className="badge">No bookings in this period.</p>}
      {days.map((d) => (
        <section key={d} className="csec" style={{ marginBottom: 22 }}>
          <div className="csec-head"><h2 className="csec-name" style={{ fontSize: 15 }}>{day(d)}</h2></div>
          <div style={{ display: "grid", gap: 6, maxWidth: 860 }}>
            {shown.filter((b) => b.startAt.startsWith(d)).map((b) => {
              const st = b.holdExpired ? { label: "Hold expired", cls: "s-on_hold" } : STATUS[b.status] ?? STATUS.confirmed, live = b.status === "confirmed" || (b.status === "pending" && !b.holdExpired);
              return (
                <div key={b.id} className="vrow" style={{ display: "block", marginBottom: 0, opacity: live ? 1 : 0.6 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <strong style={{ minWidth: 150 }}>{clock(b.startAt)} to {clock(b.endAt)}</strong>
                    <span>{b.roomName}</span>
                    <span className="badge">{b.clientName}{b.showTitle ? `, ${b.showTitle}` : ""}</span>
                    <span className={`status-pill ${st.cls}`}>{st.label}</span>
                    <span style={{ flex: 1 }} />
                    <span className="badge">{b.engineerName ? `Engineer: ${b.engineerName}` : "No engineer"}</span>
                    <span className="badge">{b.type === "walkin" ? `${dollars(b.amountDueCents)}, paid outside` : `${dollars(b.amountDueCents)}, paid ${dollars(b.paidCents ?? 0)}${b.refundedCents ? `, refunded ${dollars(b.refundedCents)}` : ""}`}</span>
                    {b.engineerConflict && <span className="status-pill s-in_review" title="The engineer's own Google calendar has something that clashes with this session">Engineer calendar conflict</span>}
                    {googleConnected && b.status === "confirmed" && (b.onCalendar ? <span className="badge" title="This booking has an event on the studio's Google calendar">On Google Calendar</span> : <button disabled={busy} onClick={async () => { const r = await call(`/api/studio/bookings/${b.id}`, "PATCH", { action: "push_calendar" }); if (r.ok) setMsg("Put on the calendar."); }}>Put on calendar</button>)}
                    {b.paymentFlag && <span className="status-pill s-in_review">{b.paymentFlag === "balance_unpaid" ? "Balance unpaid" : "Charge unpaid"}</span>}
                    {b.type === "public" && <button disabled={busy} onClick={() => openPayments(b.id)}>Payments</button>}
                    {b.status === "confirmed" && (
                      <>
                        <button disabled={busy} onClick={() => { setOpen({ id: b.id, what: "move" }); setMove(b.startAt.slice(0, 16).replace(" ", "T")); }}>Move</button>
                        <button disabled={busy} onClick={() => openEngineer(b.id)}>Engineer</button>
                      </>
                    )}
                    {live && <button className="danger" disabled={busy} onClick={async () => {
                      if (!confirm(`Cancel ${b.clientName}'s booking on ${day(b.startAt)}?`)) return;
                      const r = await call(`/api/studio/bookings/${b.id}`, "PATCH", { action: "cancel" });
                      if (r.ok) { const x = r.data.result as { refundEligible: boolean; refundedCents: number; refundErrors: string[] }; setMsg(x.refundErrors?.length ? `Cancelled, but a refund failed: ${x.refundErrors.join("; ")}. Refund it by hand in Stripe.` : x.refundedCents ? `Cancelled and refunded ${dollars(x.refundedCents)}.` : `Cancelled. Under the policy a refund is ${x.refundEligible ? "due, but nothing had been paid online" : "not due"}.`); }
                    }}>Cancel</button>}
                  </div>
                  {b.notes && <div className="badge" style={{ marginTop: 6, whiteSpace: "pre-wrap" }}>{b.notes}</div>}
                  {open?.id === b.id && open.what === "payments" && (
                    <div style={{ marginTop: 10, display: "grid", gap: 6 }}>
                      {charges === null && <span className="badge">loading…</span>}
                      {charges?.length === 0 && <span className="badge">No payments recorded.</span>}
                      {charges?.map((c) => (
                        <div key={c.id} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", fontSize: 13 }}>
                          <span className={`status-pill ${CHARGE_PILL[c.status] ?? "s-on_hold"}`}>{c.status === "succeeded" ? "Paid" : c.status === "failed" ? "Unpaid" : c.status}</span>
                          <span>{c.description}</span><strong>{dollars(c.amountCents)}</strong>
                          {c.refundedCents > 0 && <span className="badge">refunded {dollars(c.refundedCents)}</span>}
                          {c.status === "failed" && <span className="badge">{c.failureMessage || "card problem"}; {c.remindersSent} reminders sent{c.paymentLinkUrl ? "" : "; no payment link"}</span>}
                          <span style={{ flex: 1 }} />
                          {c.status === "succeeded" && c.amountCents > c.refundedCents && <button className="danger" disabled={busy} onClick={() => chargeAction(b.id, c, "refund")}>Refund</button>}
                          {(c.status === "failed" || c.status === "pending") && <button disabled={busy} onClick={() => chargeAction(b.id, c, "void")}>Void</button>}
                        </div>
                      ))}
                      <div><button onClick={() => setOpen(null)}>Close</button></div>
                    </div>
                  )}
                  {open?.id === b.id && open.what === "move" && (
                    <form style={{ display: "flex", gap: 8, marginTop: 10, alignItems: "center", flexWrap: "wrap" }} onSubmit={async (e) => { e.preventDefault(); const r = await call(`/api/studio/bookings/${b.id}`, "PATCH", { action: "reschedule", startAt: move.replace("T", " ") }); if (r.ok) { setOpen(null); setMsg("Moved."); } }}>
                      <span className="badge">New start</span>
                      <input type="datetime-local" step={900} value={move} onChange={(e) => setMove(e.target.value)} />
                      <button className="primary" disabled={busy || !move}>Move it</button>
                      <button type="button" onClick={() => setOpen(null)}>Close</button>
                    </form>
                  )}
                  {open?.id === b.id && open.what === "engineer" && (
                    <div style={{ display: "flex", gap: 8, marginTop: 10, alignItems: "center", flexWrap: "wrap" }}>
                      <span className="badge">Free for this session:</span>
                      {engineers.filter((e) => e.active && free.includes(e.id)).map((e) => <button key={e.id} disabled={busy} className={e.id === b.engineerId ? "primary" : ""} onClick={async () => { const r = await call(`/api/studio/bookings/${b.id}`, "PATCH", { action: "reassign", engineerId: e.id }); if (r.ok) { setOpen(null); setMsg(`Assigned ${e.name}.`); } }}>{e.name}</button>)}
                      {free.length === 0 && <span className="badge">checking…</span>}
                      <button onClick={() => setOpen(null)}>Close</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </>
  );
}

function NewBooking({ rooms, engineers, clients, onDone }: { rooms: Room[]; engineers: Engineer[]; clients: { id: string; name: string }[]; onDone: (note: string) => void }) {
  const today = new Date(); const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const [f, setF] = useState({ roomId: rooms[0].id, date: iso(today), time: "10:00", minutes: 120, engineerId: 0, clientId: "", clientName: "", clientEmail: "", clientPhone: "", showTitle: "", notes: "" });
  const [times, setTimes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const seq = useRef(0);
  const room = rooms.find((r) => r.id === f.roomId) ?? rooms[0];
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const start = `${f.date} ${f.time}:00`;

  useEffect(() => {
    const mine = ++seq.current; setTimes(null);
    fetch(`/api/studio/slots?roomId=${f.roomId}&from=${f.date}&to=${f.date}&duration=${f.minutes}&audience=staff`).then((r) => r.json()).then((d) => { if (mine === seq.current) setTimes((d.slots ?? []).map((s: { start: string }) => s.start.slice(11, 16))); }).catch(() => {});
  }, [f.roomId, f.date, f.minutes]);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    const r = await fetch("/api/studio/bookings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ roomId: f.roomId, startAt: start, endAt: addMinutes(start, f.minutes), engineerId: f.engineerId || undefined, clientId: f.clientId || undefined, clientName: f.clientName, clientEmail: f.clientEmail, clientPhone: f.clientPhone, showTitle: f.showTitle, notes: f.notes }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(d.error ?? "Something went wrong"); return; }
    onDone(`Booked ${d.roomName} for ${d.clientName}${d.engineerName ? ` with ${d.engineerName}` : ""}.`);
  }

  return (
    <form onSubmit={submit} className="vrow" style={{ display: "block", padding: 16, marginBottom: 20, maxWidth: 860 }}>
      <h2 className="csec-name" style={{ fontSize: 15, margin: "0 0 12px" }}>New booking</h2>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 }}>
        <label className="field"><span>Studio</span><select value={f.roomId} onChange={(e) => set("roomId", Number(e.target.value))}>{rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
        <label className="field"><span>Date</span><input type="date" value={f.date} onChange={(e) => set("date", e.target.value)} required /></label>
        <label className="field"><span>Start</span><input type="time" step={900} value={f.time} onChange={(e) => set("time", e.target.value)} required /></label>
        <label className="field"><span>Length</span><select value={f.minutes} onChange={(e) => set("minutes", Number(e.target.value))}>{DURATIONS.map((m) => <option key={m} value={m}>{hours(m)}</option>)}</select></label>
        <label className="field"><span>Engineer</span><select value={f.engineerId} onChange={(e) => set("engineerId", Number(e.target.value))}><option value={0}>Assign automatically</option>{engineers.map((en) => <option key={en.id} value={en.id}>{en.name}</option>)}</select></label>
      </div>
      <div style={{ margin: "10px 0", display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <span className="badge">Open starts that day:</span>
        {times === null ? <span className="badge">checking…</span> : times.length === 0 ? <span className="badge">none inside the studio&apos;s hours (you can still book outside them)</span> : times.map((t) => <button type="button" key={t} className={t === f.time ? "primary" : ""} onClick={() => set("time", t)}>{clock(`0000-00-00 ${t}`)}</button>)}
      </div>
      <p className="badge" style={{ margin: "0 0 12px" }}>Price: <strong>{dollars(amountFor(rates(room), f.minutes))}</strong> ({hours(f.minutes)}). Paid outside the system for now.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
        <label className="field"><span>Client account <span className="badge">(optional)</span></span><select value={f.clientId} onChange={(e) => { const c = clients.find((x) => x.id === e.target.value); setF((x) => ({ ...x, clientId: e.target.value, clientName: x.clientName || c?.name || "" })); }}><option value="">Not linked</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="field"><span>Name</span><input value={f.clientName} onChange={(e) => set("clientName", e.target.value)} required maxLength={191} /></label>
        <label className="field"><span>Email</span><input type="email" value={f.clientEmail} onChange={(e) => set("clientEmail", e.target.value)} required /></label>
        <label className="field"><span>Phone <span className="badge">(optional)</span></span><input value={f.clientPhone} onChange={(e) => set("clientPhone", e.target.value)} maxLength={50} /></label>
        <label className="field"><span>Show or project <span className="badge">(optional)</span></span><input value={f.showTitle} onChange={(e) => set("showTitle", e.target.value)} maxLength={191} /></label>
      </div>
      <label className="field" style={{ marginTop: 10 }}><span>Notes <span className="badge">(optional)</span></span><textarea rows={2} value={f.notes} onChange={(e) => set("notes", e.target.value)} maxLength={4000} /></label>
      {err && <span className="err" role="alert" style={{ display: "block", marginTop: 8 }}>{err}</span>}
      <div style={{ marginTop: 12 }}><button className="primary" disabled={busy}>Book it</button></div>
    </form>
  );
}
