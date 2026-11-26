"use client";
import { useEffect, useRef, useState } from "react";
import { amountFor, dollars } from "@/lib/studio/pricing";
import { addMinutes } from "@/lib/studio/time";

type Room = { id: number; name: string; description: string; hourlyRateCents: number; halfDayRateCents: number; fullDayRateCents: number; depositPercent: number; consent: string };
type Config = { ready: boolean; rooms: Room[]; publishableKey: string; stripeJsUrl: string; overtime: string; timezone: string; minHours: number; maxHours: number };
type StripeLike = { elements: (o: object) => { create: (t: string, o?: object) => { mount: (el: HTMLElement) => void; destroy: () => void } }; confirmPayment: (o: object) => Promise<{ error?: { message?: string } }> };
type Elements = ReturnType<StripeLike["elements"]>;

const clock = (s: string) => { const h = Number(s.slice(11, 13)); return `${h % 12 || 12}:${s.slice(14, 16)} ${h < 12 ? "AM" : "PM"}`; };
const longDate = (d: string) => new Date(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
const today = () => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`; };
const rates = (r: Room) => ({ hourly_rate_cents: r.hourlyRateCents, half_day_rate_cents: r.halfDayRateCents, full_day_rate_cents: r.fullDayRateCents });

function loadStripe(url: string): Promise<(key: string) => StripeLike> {
  const w = window as unknown as { Stripe?: (key: string) => StripeLike };
  if (w.Stripe) return Promise.resolve(w.Stripe);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = url; s.async = true;
    s.onload = () => (w.Stripe ? resolve(w.Stripe) : reject(new Error("The payment form didn't load.")));
    s.onerror = () => reject(new Error("We couldn't load the payment form. Check your connection and try again."));
    document.head.appendChild(s);
  });
}

// Pick a studio, length and time; give your details; pay by card; get booked. The server decides the price and holds the slot; this page only
// previews the same calculation and never sends an amount. The booking is confirmed by Stripe's webhook, which this page waits for.
export default function BookingFlow() {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [step, setStep] = useState<"pick" | "details" | "pay" | "confirming" | "done">("pick");
  const [roomId, setRoomId] = useState(0);
  const [hours, setHours] = useState(2);
  const [date, setDate] = useState(today());
  const [slots, setSlots] = useState<string[] | null>(null);
  const [next, setNext] = useState("");
  const [start, setStart] = useState("");
  const [f, setF] = useState({ clientName: "", clientEmail: "", clientPhone: "", showTitle: "", showDescription: "", attendeeCount: "1", notes: "", consent: false });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [pay, setPay] = useState<{ token: string; amount: number; full: boolean } | null>(null);
  const [booked, setBooked] = useState<{ roomName: string; startAt: string; endAt: string } | null>(null);
  const [slow, setSlow] = useState(false);
  const stripeRef = useRef<StripeLike | null>(null);
  const elementsRef = useRef<Elements | null>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);

  useEffect(() => { fetch("/api/book/config").then((r) => r.json()).then((c: Config) => { setCfg(c); if (c.rooms[0]) setRoomId(c.rooms[0].id); }).catch(() => setErr("We couldn't load the booking page. Please refresh.")); }, []);
  const room = cfg?.rooms.find((r) => r.id === roomId);

  useEffect(() => {
    if (!room) return;
    const mine = ++seq.current; setSlots(null); setNext(""); setStart("");
    fetch(`/api/book/slots?room=${room.id}&from=${date}&to=${date}&duration=${hours}`).then((r) => r.json()).then((d) => {
      if (mine !== seq.current) return;
      setSlots((d.slots ?? []).map((s: { start: string }) => s.start)); setNext(d.nextAvailable ?? "");
    }).catch(() => { if (mine === seq.current) setSlots([]); });
  }, [room, date, hours]);

  // once a payment has been started, show the card form
  useEffect(() => {
    if (step !== "pay" || !pay || !cfg) return;
    let cancelled = false;
    (async () => {
      try {
        const Stripe = await loadStripe(cfg.stripeJsUrl);
        if (cancelled || !mountRef.current) return;
        const stripe = Stripe(cfg.publishableKey);
        const elements = stripe.elements({ clientSecret: secretRef.current, appearance: { theme: "night" } });
        elements.create("payment").mount(mountRef.current);
        stripeRef.current = stripe; elementsRef.current = elements;
      } catch (e) { setErr((e as Error).message); }
    })();
    return () => { cancelled = true; };
  }, [step, pay, cfg]);
  const secretRef = useRef("");

  const total = room ? amountFor(rates(room), hours * 60) : 0;
  const deposit = room ? Math.round((total * room.depositPercent) / 100) : 0;
  const end = start ? addMinutes(start, hours * 60) : "";

  async function startCheckout(e: React.FormEvent) {
    e.preventDefault(); setErr("");
    if (!f.consent) { setErr("Please tick the box authorizing the balance and any overtime or add-on charges."); return; }
    setBusy(true);
    const r = await fetch("/api/book/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ roomId, startAt: start, durationHours: hours, ...f, attendeeCount: Number(f.attendeeCount) }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(d.error ?? "Something went wrong. Please try again."); if (r.status === 409) setStep("pick"); return; }
    secretRef.current = d.clientSecret; setPay({ token: d.manageToken, amount: d.amountCents, full: d.paidInFull }); setStep("pay");
  }

  async function confirmPay() {
    if (!stripeRef.current || !elementsRef.current || !pay) return;
    setBusy(true); setErr("");
    const { error } = await stripeRef.current.confirmPayment({ elements: elementsRef.current, redirect: "if_required", confirmParams: { receipt_email: f.clientEmail } });
    if (error) { setBusy(false); setErr(error.message ?? "Your card couldn't be charged. Please check the details and try again."); return; }
    setStep("confirming"); setBusy(false);
    const began = Date.now();
    for (;;) { // the webhook confirms the booking; wait for it
      await new Promise((r) => setTimeout(r, 1500));
      const s = await fetch(`/api/book/status?token=${pay.token}`).then((r) => r.json()).catch(() => null);
      if (s?.confirmed) { setBooked(s); setStep("done"); return; }
      if (Date.now() - began > 12_000) setSlow(true);
      if (Date.now() - began > 90_000) return;
    }
  }

  if (!cfg) return <p className="badge">{err || "Loading…"}</p>;
  if (!cfg.ready || cfg.rooms.length === 0) return <div><h1>Book a session</h1><p className="badge">Online booking isn&apos;t available right now. Please contact us directly and we&apos;ll set up your session.</p></div>;

  const card = { background: "var(--panel)", borderRadius: 12, padding: 18, marginBottom: 16 } as const;
  return (
    <div>
      <h1 style={{ marginBottom: 4 }}>Book a session</h1>
      <p className="badge" style={{ margin: "0 0 18px" }}>Times are studio time ({cfg.timezone.replace("_", " ")}).</p>

      {step === "pick" && (
        <>
          <div style={card}>
            {cfg.rooms.length > 1 && <label className="field"><span>Studio</span><select value={roomId} onChange={(e) => setRoomId(Number(e.target.value))}>{cfg.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>}
            {room?.description && <p className="badge" style={{ whiteSpace: "pre-wrap" }}>{room.description}</p>}
            <span className="badge" style={{ display: "block", margin: "12px 0 6px" }}>How many hours? 4 to 7 hours books at the half-day rate, 8 at the full-day rate.</span>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {Array.from({ length: cfg.maxHours - cfg.minHours + 1 }, (_, i) => cfg.minHours + i).map((h) => (
                <button key={h} type="button" className={h === hours ? "primary" : ""} disabled={!room || amountFor(rates(room), h * 60) <= 0} onClick={() => setHours(h)} style={{ minWidth: 92 }}>
                  {h} {h === 1 ? "hour" : "hours"}<br /><span style={{ fontSize: 12, opacity: 0.8 }}>{room ? dollars(amountFor(rates(room), h * 60)) : ""}</span>
                </button>
              ))}
            </div>
          </div>
          <div style={card}>
            <label className="field"><span>Day</span><input type="date" min={today()} value={date} onChange={(e) => setDate(e.target.value)} /></label>
            <div style={{ marginTop: 12 }}>
              {slots === null && <span className="badge">Loading available times…</span>}
              {slots && slots.length === 0 && (
                <span className="badge">No times available that day.{next && <> Next opening: <button type="button" className="linkbtn" onClick={() => setDate(next)}>{longDate(next)}</button></>}</span>
              )}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {slots?.map((s) => <button key={s} type="button" className={s === start ? "primary" : ""} onClick={() => setStart(s)}>{clock(s)}</button>)}
              </div>
            </div>
          </div>
          {err && <span className="err" role="alert" style={{ display: "block", marginBottom: 10 }}>{err}</span>}
          <button className="primary" disabled={!start} onClick={() => { setErr(""); setStep("details"); }}>Continue</button>
        </>
      )}

      {step === "details" && room && (
        <form onSubmit={startCheckout}>
          <div style={card}>
            <strong>{room.name}</strong><br />
            <span className="badge">{longDate(start.slice(0, 10))}, {clock(start)} to {clock(end)} ({hours} {hours === 1 ? "hour" : "hours"})</span><br />
            <span className="badge">Total {dollars(total)}{deposit < total ? `. Pay a ${room.depositPercent}% deposit (${dollars(deposit)}) now; the rest is charged to your card when your session ends.` : ". Paid in full now."}</span>
            <button type="button" className="linkbtn" style={{ marginLeft: 8 }} onClick={() => setStep("pick")}>Change</button>
          </div>
          <div style={{ ...card, display: "grid", gap: 12 }}>
            <label className="field"><span>Name</span><input required value={f.clientName} maxLength={191} onChange={(e) => setF({ ...f, clientName: e.target.value })} autoComplete="name" /></label>
            <label className="field"><span>Email</span><input required type="email" value={f.clientEmail} onChange={(e) => setF({ ...f, clientEmail: e.target.value })} autoComplete="email" /></label>
            <label className="field"><span>Phone <span className="badge">(optional)</span></span><input value={f.clientPhone} maxLength={50} onChange={(e) => setF({ ...f, clientPhone: e.target.value })} autoComplete="tel" /></label>
            <label className="field"><span>Show or project title</span><input required value={f.showTitle} maxLength={191} onChange={(e) => setF({ ...f, showTitle: e.target.value })} /></label>
            <label className="field"><span>Tell us about your show or what you&apos;re filming</span><textarea required rows={3} value={f.showDescription} maxLength={4000} onChange={(e) => setF({ ...f, showDescription: e.target.value })} /></label>
            <label className="field"><span>How many people will be attending?</span><input required type="number" min={1} max={500} value={f.attendeeCount} onChange={(e) => setF({ ...f, attendeeCount: e.target.value })} style={{ width: 120 }} /></label>
            <label className="field"><span>Notes <span className="badge">(optional)</span></span><textarea rows={2} value={f.notes} maxLength={4000} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
          </div>
          <div style={card}>
            <p className="badge" style={{ marginTop: 0 }}>{cfg.overtime}</p>
            <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 13.5 }}><input type="checkbox" checked={f.consent} onChange={(e) => setF({ ...f, consent: e.target.checked })} style={{ marginTop: 3 }} /><span>{room.consent}</span></label>
          </div>
          {err && <span className="err" role="alert" style={{ display: "block", marginBottom: 10 }}>{err}</span>}
          <button className="primary" disabled={busy}>{busy ? "Holding your time…" : deposit < total ? "Continue to payment (deposit)" : "Continue to payment"}</button>
        </form>
      )}

      {step === "pay" && pay && (
        <div>
          <div style={card}><strong>{room?.name}</strong><br /><span className="badge">{longDate(start.slice(0, 10))}, {clock(start)} to {clock(end)}</span><br /><span className="badge">We&apos;re holding this time for you while you pay.</span></div>
          <div style={card}><div ref={mountRef} id="payment-element" aria-label="Card details" /></div>
          {err && <span className="err" role="alert" style={{ display: "block", marginBottom: 10 }}>{err}</span>}
          <button className="primary" disabled={busy} onClick={confirmPay}>{busy ? "Processing…" : `Pay ${dollars(pay.amount)} & book`}</button>
        </div>
      )}

      {step === "confirming" && <div style={card} role="status"><strong>Payment received, confirming your booking…</strong><p className="badge" style={{ marginBottom: 0 }}>{slow ? "Still confirming. This can take a few seconds. Your payment is safe: you'll get a confirmation email as soon as it's done, so it's fine to close this page." : "One moment."}</p></div>}

      {step === "done" && booked && (
        <div style={card} role="status">
          <h2 style={{ marginTop: 0 }}>You&apos;re booked!</h2>
          <p><strong>{booked.roomName}</strong><br />{longDate(booked.startAt.slice(0, 10))}, {clock(booked.startAt)} to {clock(booked.endAt)}</p>
          <p className="badge">We&apos;ve emailed a confirmation to {f.clientEmail}, with a link to set up your account so you can see your bookings.</p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <a className="btn-like primary" href={`/booking/${pay?.token}`}>View, reschedule or cancel</a>
            <a className="btn-like" href={`/api/booking/${pay?.token}/ics`}>Add to calendar (.ics)</a>
          </div>
        </div>
      )}
    </div>
  );
}
