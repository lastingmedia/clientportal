"use client";
import { useEffect, useRef, useState } from "react";
import { amountFor, dollars } from "@/lib/studio/pricing";
import { addMinutes } from "@/lib/studio/time";

type Room = { id: number; name: string; description: string; hourlyRateCents: number; halfDayRateCents: number; fullDayRateCents: number; depositPercent: number; consent: string; workedExample: string };
type Look = { slot: number; label: string; imageUrl: string };
type Booked = { roomName: string; startAt: string; endAt: string; showTitle?: string; address?: string; googleCalendarUrl?: string; paidCents?: number; totalCents?: number; balanceCents?: number };
type Config = { ready: boolean; rooms: Room[]; publishableKey: string; stripeJsUrl: string; overtime: string; timezone: string; minHours: number; maxHours: number; looks: Look[]; addons: { name: string; description: string; priceCents: number }[]; redirectUrl: string; address: string; cutoffHours: number; me: { name: string; email: string; phone: string } | null };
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

// The checkout in progress is remembered for this browser tab, so going back or reloading returns to the payment step (its hold is server-side).
const CHECKOUT_KEY = "lmb-checkout";
type SavedCheckout = { token: string; secret: string; amount: number; full: boolean; roomId: number; hours: number; start: string };
const readSaved = (): SavedCheckout | null => { try { return JSON.parse(sessionStorage.getItem(CHECKOUT_KEY) || "null"); } catch { return null; } };
const writeSaved = (v: SavedCheckout | null) => { try { if (v) sessionStorage.setItem(CHECKOUT_KEY, JSON.stringify(v)); else sessionStorage.removeItem(CHECKOUT_KEY); } catch { /* private window: nothing is remembered */ } };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad2 = (n: number) => String(n).padStart(2, "0");
const daysIn = (ym: string) => new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate();
const shiftMonth = (ym: string, by: number) => { const d = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + by, 1); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; };

// A month grid. Days with no openings are greyed out and can't be chosen; `open` is null while the month is loading.
export function DayCalendar({ month, onMonth, open, selected, onPick, today, lastMonth }: { month: string; onMonth: (m: string) => void; open: Set<string> | null; selected: string; onPick: (d: string) => void; today: string; lastMonth: string }) {
  const first = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1).getDay(); // 0 = Sunday
  const cells: (string | null)[] = [...Array(first).fill(null), ...Array.from({ length: daysIn(month) }, (_, i) => `${month}-${pad2(i + 1)}`)];
  const canPrev = month > today.slice(0, 7), canNext = month < lastMonth;
  const nav = (disabled: boolean) => ({ width: 36, height: 36, padding: 0, opacity: disabled ? 0.35 : 1 }) as const;
  return (
    <div style={{ maxWidth: 360 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <button type="button" aria-label="Previous month" disabled={!canPrev} onClick={() => onMonth(shiftMonth(month, -1))} style={nav(!canPrev)}>‹</button>
        <strong aria-live="polite">{MONTHS[Number(month.slice(5, 7)) - 1]} {month.slice(0, 4)}</strong>
        <button type="button" aria-label="Next month" disabled={!canNext} onClick={() => onMonth(shiftMonth(month, 1))} style={nav(!canNext)}>›</button>
      </div>
      <div role="grid" aria-label="Days" style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4, textAlign: "center" }}>
        {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => <span key={d} className="badge" style={{ fontSize: 12 }}>{d}</span>)}
        {cells.map((d, i) => {
          if (!d) return <span key={`b${i}`} />;
          const can = !!open?.has(d), on = d === selected;
          return (
            <button key={d} type="button" role="gridcell" disabled={!can} aria-pressed={on} aria-label={`${longDate(d)}${can ? "" : ", no times available"}`} onClick={() => onPick(d)}
              style={{ height: 40, padding: 0, opacity: can ? 1 : 0.3, fontWeight: can ? 600 : 400, outline: d === today && !on ? "1px solid var(--line-2)" : undefined, ...(on ? { background: "var(--accent)", color: "var(--on-accent)", border: "2px solid var(--accent)" } : can ? { background: "var(--panel)", color: "var(--text)", borderColor: "var(--line-2)" } : {}) }}>
              {Number(d.slice(8, 10))}
            </button>
          );
        })}
      </div>
      <p className="badge" style={{ margin: "8px 0 0" }}>{open === null ? "Loading available days…" : open.size === 0 ? "No openings this month." : "Greyed-out days have no openings."}</p>
    </div>
  );
}

// Pick a studio, length and time; give your details; pay by card; get booked. The server decides the price and holds the slot; this page only
// previews the same calculation and never sends an amount. The booking is confirmed by Stripe's webhook, which this page waits for.
export default function BookingFlow() {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [step, setStep] = useState<"pick" | "details" | "pay" | "confirming" | "done">("pick");
  // each step starts at its top: the page scrolls back up when the step changes (the scroll area is the app's content pane)
  const topRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (step !== "pick") topRef.current?.scrollIntoView({ block: "start" }); }, [step]);
  const [roomId, setRoomId] = useState(0);
  const [hours, setHours] = useState(2);
  const [date, setDate] = useState(""); // the day comes first; nothing is chosen until the customer picks one
  const [month, setMonth] = useState(today().slice(0, 7));
  const [openDays, setOpenDays] = useState<Set<string> | null>(null);
  const [slots, setSlots] = useState<string[] | null>(null);
  const [next, setNext] = useState("");
  const [start, setStart] = useState("");
  const [f, setF] = useState({ clientName: "", clientEmail: "", clientPhone: "", showTitle: "", showDescription: "", attendeeCount: "1", notes: "", consent: false });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [pay, setPay] = useState<{ token: string; amount: number; full: boolean } | null>(null);
  const [booked, setBooked] = useState<Booked | null>(null);
  const [look, setLook] = useState("");
  const [slow, setSlow] = useState(false);
  const stripeRef = useRef<StripeLike | null>(null);
  const elementsRef = useRef<Elements | null>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);

  useEffect(() => { fetch("/api/book/config").then((r) => r.json()).then((c: Config) => { setCfg(c); if (c.rooms[0]) setRoomId(c.rooms[0].id); if (c.me) setF((x) => ({ ...x, clientName: c.me!.name, clientEmail: c.me!.email, clientPhone: c.me!.phone })); }).catch(() => setErr("We couldn't load the booking page. Please refresh.")); }, []);
  const room = cfg?.rooms.find((r) => r.id === roomId);

  // a checkout started in this tab resumes at the payment step while its hold is still live; otherwise it's forgotten
  useEffect(() => {
    if (!cfg) return;
    const saved = readSaved();
    if (!saved?.token) return;
    fetch(`/api/book/status?token=${encodeURIComponent(saved.token)}`).then((r) => r.json()).then((s) => {
      if (!s?.holdLive) { writeSaved(null); return; }
      secretRef.current = saved.secret; setRoomId(saved.roomId); setHours(saved.hours); setStart(saved.start);
      setPay({ token: saved.token, amount: saved.amount, full: saved.full }); setStep("pay");
    }).catch(() => {});
  }, [cfg]);

  // which days of the shown month have any opening (judged on the shortest session, so a day is pickable if anything fits)
  const monthSeq = useRef(0);
  useEffect(() => {
    if (!room || !cfg) return;
    const mine = ++monthSeq.current; setOpenDays(null);
    const t = today(), first = `${month}-01`, from = first < t ? t : first, to = `${month}-${String(new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate()).padStart(2, "0")}`;
    if (to < from) { setOpenDays(new Set()); return; }
    fetch(`/api/book/slots?room=${room.id}&from=${from}&to=${to}&duration=${cfg.minHours}`).then((r) => r.json()).then((d) => {
      if (mine === monthSeq.current) setOpenDays(new Set(((d.slots ?? []) as { start: string }[]).map((s) => s.start.slice(0, 10))));
    }).catch(() => { if (mine === monthSeq.current) setOpenDays(new Set()); });
  }, [room, cfg, month]);
  // the booking window is about two months; don't offer months beyond it
  const lastMonth = (() => { const d = new Date(); d.setDate(d.getDate() + 62); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; })();

  useEffect(() => {
    if (!room) return;
    if (!date) { setSlots(null); setNext(""); setStart(""); return; }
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
    const r = await fetch("/api/book/checkout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ roomId, startAt: start, durationHours: hours, studioLook: look, ...f, attendeeCount: Number(f.attendeeCount) }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(d.error ?? "Something went wrong. Please try again."); if (r.status === 409) setStep("pick"); return; }
    secretRef.current = d.clientSecret; setPay({ token: d.manageToken, amount: d.amountCents, full: d.paidInFull }); setStep("pay");
    writeSaved({ token: d.manageToken, secret: d.clientSecret, amount: d.amountCents, full: d.paidInFull, roomId, hours, start });
  }

  // "Start over" on the payment step: free the held time and go back to choosing a time
  async function startOver() {
    if (pay) await fetch("/api/book/release", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: pay.token }) }).catch(() => {});
    writeSaved(null); setPay(null); setStart(""); setErr(""); setStep("pick");
  }

  async function confirmPay() {
    if (!stripeRef.current || !elementsRef.current || !pay) return;
    setBusy(true); setErr("");
    const { error } = await stripeRef.current.confirmPayment({ elements: elementsRef.current, redirect: "if_required", confirmParams: { receipt_email: f.clientEmail } });
    if (error) { setBusy(false); setErr(error.message ?? "Your card couldn't be charged. Please check the details and try again."); return; }
    writeSaved(null); setStep("confirming"); setBusy(false);
    const began = Date.now();
    for (;;) { // the webhook confirms the booking; wait for it
      await new Promise((r) => setTimeout(r, 1500));
      const s = await fetch(`/api/book/status?token=${pay.token}`).then((r) => r.json()).catch(() => null);
      if (s?.confirmed) { setBooked(s); setStep("done"); if (cfg?.redirectUrl) window.location.assign(cfg.redirectUrl); return; }
      if (Date.now() - began > 12_000) setSlow(true);
      if (Date.now() - began > 90_000) return;
    }
  }

  if (!cfg) return <p className="badge">{err || "Loading…"}</p>;
  if (!cfg.ready || cfg.rooms.length === 0) return <div><h1>Book a session</h1><p className="badge">Online booking isn&apos;t available right now. Please contact us directly and we&apos;ll set up your session.</p></div>;

  const card = { background: "var(--panel)", borderRadius: 12, padding: 18, marginBottom: 16 } as const;
  const hasLooks = cfg.looks.length > 0, num = hasLooks ? 1 : 0; // the look step, when there is one, is step 1
  return (
    <div ref={topRef}>
      <h1 style={{ marginBottom: 4 }}>Book a session</h1>
      <p className="badge" style={{ margin: "0 0 18px" }}>Times are studio time ({cfg.timezone.replace("_", " ")}).</p>

      {step === "pick" && (
        <>
          {(cfg.rooms.length > 1 || room?.description) && (
            <div style={card}>
              {cfg.rooms.length > 1 && <label className="field"><span>Studio</span><select value={roomId} onChange={(e) => { setRoomId(Number(e.target.value)); setDate(""); }}>{cfg.rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>}
              {room?.description && <p className="badge" style={{ whiteSpace: "pre-wrap", margin: cfg.rooms.length > 1 ? "10px 0 0" : 0 }}>{room.description}</p>}
            </div>
          )}
          {hasLooks && (
            <div style={card}>
              <strong style={{ display: "block", marginBottom: 4 }}>1. Choose a look</strong>
              <span className="badge" style={{ display: "block", margin: "0 0 10px" }}>Which setup would you like for your session?</span>
              <div role="radiogroup" aria-label="Studio look" className="look-grid">
                {cfg.looks.map((l) => (
                  <button key={l.slot} type="button" role="radio" aria-checked={look === l.label} onClick={() => setLook(l.label)} style={{ padding: 0, overflow: "hidden", textAlign: "left", outline: look === l.label ? "3px solid var(--accent)" : undefined, outlineOffset: 2 }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={l.imageUrl} alt="" style={{ display: "block", width: "100%", aspectRatio: "4 / 3", objectFit: "cover" }} />
                    <span style={{ display: "block", padding: "8px 10px", fontWeight: look === l.label ? 700 : 500 }}>{look === l.label ? "✓ " : ""}{l.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="pick-grid">
          <div style={card}>
            <strong style={{ display: "block", marginBottom: 10 }}>{num + 1}. Choose a day</strong>
            <DayCalendar month={month} onMonth={setMonth} open={openDays} selected={date} onPick={setDate} today={today()} lastMonth={lastMonth} />
          </div>
          <div className="pick-side">
          <div style={card}>
            <strong style={{ display: "block", marginBottom: 4 }}>{num + 2}. How many hours?</strong>
            <span className="badge" style={{ display: "block", margin: "0 0 8px" }}>4 to 7 hours books at the half-day rate, 8 at the full-day rate.</span>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {Array.from({ length: cfg.maxHours - cfg.minHours + 1 }, (_, i) => cfg.minHours + i).map((h) => (
                <button key={h} type="button" className={h === hours ? "primary" : ""} disabled={!room || amountFor(rates(room), h * 60) <= 0} onClick={() => setHours(h)} style={{ minWidth: 92 }}>
                  {h} {h === 1 ? "hour" : "hours"}<br /><span style={{ fontSize: 12, opacity: 0.8 }}>{room ? dollars(amountFor(rates(room), h * 60)) : ""}</span>
                </button>
              ))}
            </div>
          </div>
          <div style={card}>
            <strong style={{ display: "block", marginBottom: 10 }}>{num + 3}. Choose a start time{date ? ` on ${longDate(date)}` : ""}</strong>
            {!date && <span className="badge">Pick a day above to see the times.</span>}
            {date && slots === null && <span className="badge">Loading available times…</span>}
            {date && slots && slots.length === 0 && (
              <span className="badge">No {hours}-hour times that day.{hours > cfg.minHours ? " Try a shorter session, or pick another day." : ""}{next && <> Next opening for {hours} {hours === 1 ? "hour" : "hours"}: <button type="button" className="linkbtn" onClick={() => { setDate(next); setMonth(next.slice(0, 7)); }}>{longDate(next)}</button></>}</span>
            )}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {slots?.map((s) => <button key={s} type="button" className={s === start ? "primary" : ""} onClick={() => setStart(s)}>{clock(s)}</button>)}
            </div>
          </div>
          </div>
          </div>
          {err && <span className="err" role="alert" style={{ display: "block", marginBottom: 10 }}>{err}</span>}
          <button className="primary" disabled={!start || (hasLooks && !look)} onClick={() => { setErr(""); setStep("details"); }}>Continue</button>
          {hasLooks && !look && <span className="badge" style={{ marginLeft: 10 }}>Choose a look first.</span>}
        </>
      )}

      {step === "details" && room && (
        <form onSubmit={startCheckout}>
          <div style={card}>
            <strong>{room.name}</strong><br />
            <span className="badge">{longDate(start.slice(0, 10))}, {clock(start)} to {clock(end)} ({hours} {hours === 1 ? "hour" : "hours"})</span><br />
            {look && <><span className="badge">Look: {look}</span><br /></>}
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
            <p className="badge">{room.workedExample}</p>
            {cfg.addons.length > 0 && (
              <div style={{ margin: "0 0 12px" }}>
                <span className="badge" style={{ display: "block" }}>Add-on services, charged to your card only if you use them:</span>
                <ul style={{ margin: "4px 0 0", paddingLeft: 18, fontSize: 13.5 }}>
                  {cfg.addons.map((a) => <li key={a.name}>{a.name}: {dollars(a.priceCents)}{a.description ? <span className="badge"> ({a.description})</span> : null}</li>)}
                </ul>
              </div>
            )}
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
          <button type="button" className="linkbtn" disabled={busy} onClick={startOver} style={{ marginLeft: 12 }}>Start over</button>
        </div>
      )}

      {step === "confirming" && <div style={card} role="status"><strong>Payment received, confirming your booking…</strong><p className="badge" style={{ marginBottom: 0 }}>{slow ? "Still confirming. This can take a few seconds. Your payment is safe: you'll get a confirmation email as soon as it's done, so it's fine to close this page." : "One moment."}</p></div>}

      {step === "done" && booked && (
        <div style={card} role="status">
          <h2 style={{ marginTop: 0 }}>{f.clientName.trim() ? `You're booked, ${f.clientName.trim().split(/\s+/)[0]}!` : "You're booked!"}</h2>
          <p className="badge" style={{ marginTop: 0 }}>A confirmation is on its way to {f.clientEmail}.</p>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", margin: "0 0 18px" }}>
            {booked.googleCalendarUrl && <a className="btn-like primary" href={booked.googleCalendarUrl} target="_blank" rel="noreferrer">Add to Google Calendar</a>}
            <a className="btn-like" href={`/api/booking/${pay?.token}/ics`}>Apple / Outlook (.ics)</a>
            <a className="btn-like" href={`/booking/${pay?.token}`}>Reschedule or cancel</a>
            <a className="btn-like" href="/">Go to your dashboard</a>
          </div>
          <dl style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "6px 16px", margin: "0 0 14px", fontSize: 14 }}>
            <dt className="badge" style={{ margin: 0 }}>When</dt><dd style={{ margin: 0 }}>{longDate(booked.startAt.slice(0, 10))}, {clock(booked.startAt)} to {clock(booked.endAt)}</dd>
            <dt className="badge" style={{ margin: 0 }}>Studio</dt><dd style={{ margin: 0 }}>{booked.roomName} ({hours} {hours === 1 ? "hour" : "hours"}){look ? `, ${look}` : ""}</dd>
            {booked.address && <><dt className="badge" style={{ margin: 0 }}>Where</dt><dd style={{ margin: 0, whiteSpace: "pre-wrap" }}>{booked.address}</dd></>}
            {booked.showTitle && <><dt className="badge" style={{ margin: 0 }}>Show or project</dt><dd style={{ margin: 0 }}>{booked.showTitle}</dd></>}
            {typeof booked.paidCents === "number" && <><dt className="badge" style={{ margin: 0 }}>Paid today</dt><dd style={{ margin: 0 }}>{dollars(booked.paidCents)}{booked.balanceCents ? ` (deposit toward ${dollars(booked.totalCents ?? 0)})` : ""}</dd></>}
            {booked.balanceCents ? <><dt className="badge" style={{ margin: 0 }}>Remaining balance</dt><dd style={{ margin: 0 }}>{dollars(booked.balanceCents)}, charged to the same card when your session ends</dd></> : null}
          </dl>
          <h3 style={{ margin: "18px 0 6px" }}>Good to know</h3>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13.5, display: "grid", gap: 4 }}>
            <li>We&apos;ll email you reminders before your session.</li>
            <li>Your time starts at your booked start. Arriving late doesn&apos;t move the end time.</li>
            <li>{cfg.overtime}</li>
            <li>Need to reschedule or cancel? You can do it yourself up to {cfg.cutoffHours} hours before your session.</li>
          </ul>
          <h3 style={{ margin: "18px 0 6px" }}>Your account</h3>
          <p className="badge" style={{ margin: 0 }}>We&apos;ve set up a Lasting Media account for {f.clientEmail} where you can see all your bookings and payments. Check your confirmation email for the link to set your password, or <a href="/bookings">see your bookings</a>.</p>
        </div>
      )}
    </div>
  );
}
