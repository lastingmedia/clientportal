"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { Addon } from "@/lib/studio/closeout";
import type { Blackout, Room, Rule } from "@/lib/studio/setup";
import { Icon } from "./icons";
import { EmailLinksCard, LooksCard, ReadinessCard, type EmailDetails, type LookView } from "./studio-setup-extras";
import type { Readiness } from "@/lib/studio/readiness";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const money = (c: number) => (c / 100).toFixed(2);
const cents = (s: string) => Math.round(Number(s.replace(/[$,\s]/g, "")) * 100);
type Settings = { bufferMinutes: number; holdMinutes: number; cancellationCutoffHours: number; reminderCount: number; reminderIntervalHours: number; overtimeRateCents: number; overtimeThresholdMinutes: number; closeoutSanityCents: number; dailySummaryHour: number; studioAddress: string; reminder5Day: number; reminderDayBefore: number; reminderMorning: number; reminderMorningHour: number };
type Mode = "test" | "live";
type StripeKeys = { secretSet: boolean; secretHint: string; publishableSet: boolean; publishableHint: string; webhookSet: boolean; webhookHint: string };
export type StripeStatus = { mode: Mode; test: StripeKeys; live: StripeKeys; webhookUrl: string };

async function api(url: string, method: string, body?: object): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, data };
}

// Where the studio is set up: studios and their weekly hours, and blackout dates.
export default function StudioSetupView({ rooms, blackouts, settings, timezone, stripe, addons, googleNotice, readiness, looks }: { readiness: Readiness; looks: LookView[]; rooms: Room[]; blackouts: Blackout[]; settings: Settings; timezone: string; stripe: StripeStatus; addons: Addon[]; googleNotice: string }) {
  return (
    <>
      <div className="client-head"><div><h1>Studio setup</h1><p className="badge" style={{ margin: "4px 0 0" }}>Everything here uses studio time ({timezone.replace("_", " ")}).</p></div></div>
      <ReadinessCard r={readiness} />
      <PaymentsCard s={stripe} />
      <GoogleCard notice={googleNotice} />
      <SettingsCard settings={settings} />
      <EmailLinksCard d={settings as unknown as EmailDetails} />
      <LooksCard looks={looks} />
      <section className="csec">
        <div className="csec-head"><h2 className="csec-name">Studios</h2><span className="badge">Each studio has its own rates and weekly hours.</span></div>
        <div style={{ display: "grid", gap: 10, maxWidth: 860 }}>
          {rooms.map((r) => <RoomCard key={r.id} room={r} />)}
          <RoomCard />
        </div>
      </section>
      <section className="csec">
        <div className="csec-head"><h2 className="csec-name">Add-ons</h2><span className="badge">What can be added to a session at close-out, charged to the card on file.</span></div>
        <div style={{ display: "grid", gap: 8, maxWidth: 860 }}>
          {addons.map((a) => <AddonRow key={a.id} addon={a} />)}
          <AddonRow />
        </div>
      </section>
      <section className="csec">
        <div className="csec-head"><h2 className="csec-name">Blackout dates</h2><span className="badge">Times nobody can book: holidays, repairs, private events.</span></div>
        <Blackouts blackouts={blackouts} rooms={rooms} />
      </section>
    </>
  );
}

function useSave() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const run = async (fn: () => Promise<{ ok: boolean; data: Record<string, unknown> }>, saved = "Saved") => {
    setBusy(true); setErr(""); setNote("");
    const r = await fn();
    setBusy(false);
    if (!r.ok) { setErr((r.data.error as string) ?? "Something went wrong"); return false; }
    setNote(saved); router.refresh(); return true;
  };
  return { busy, err, note, run };
}
const Msg = ({ err, note }: { err: string; note: string }) => <>{note && <span className="badge" role="status">{note}</span>}{err && <span className="err" role="alert">{err}</span>}</>;

function SettingsCard({ settings }: { settings: Settings }) {
  const [s, setS] = useState({ bufferMinutes: String(settings.bufferMinutes), holdMinutes: String(settings.holdMinutes), cancellationCutoffHours: String(settings.cancellationCutoffHours), reminderCount: String(settings.reminderCount), reminderIntervalHours: String(settings.reminderIntervalHours), overtimeRate: (settings.overtimeRateCents / 100).toFixed(2), overtimeThresholdMinutes: String(settings.overtimeThresholdMinutes), closeoutSanity: (settings.closeoutSanityCents / 100).toFixed(2), dailySummaryHour: String(settings.dailySummaryHour), studioAddress: settings.studioAddress, reminderMorningHour: String(settings.reminderMorningHour) });
  const [rem, setRem] = useState({ five: settings.reminder5Day === 1, before: settings.reminderDayBefore === 1, morning: settings.reminderMorning === 1 });
  const { busy, err, note, run } = useSave();
  const field = (k: keyof typeof s, label: string, help: string) => (
    <label className="field" style={{ flex: "1 1 200px" }}><span>{label}</span><input inputMode="numeric" value={s[k]} onChange={(e) => setS({ ...s, [k]: e.target.value })} /><span className="badge">{help}</span></label>
  );
  return (
    <section className="csec">
      <div className="csec-head"><h2 className="csec-name">Booking rules</h2></div>
      <form className="vrow" style={{ display: "block", padding: 16, maxWidth: 860 }} onSubmit={(e) => { e.preventDefault(); run(() => api("/api/studio/settings", "PUT", { bufferMinutes: Number(s.bufferMinutes), holdMinutes: Number(s.holdMinutes), cancellationCutoffHours: Number(s.cancellationCutoffHours), reminderCount: Number(s.reminderCount), reminderIntervalHours: Number(s.reminderIntervalHours), overtimeRateCents: Math.round(Number(s.overtimeRate.replace(/[$,\s]/g, "")) * 100), overtimeThresholdMinutes: Number(s.overtimeThresholdMinutes), closeoutSanityCents: Math.round(Number(s.closeoutSanity.replace(/[$,\s]/g, "")) * 100), dailySummaryHour: Number(s.dailySummaryHour), studioAddress: s.studioAddress, reminder5Day: rem.five ? 1 : 0, reminderDayBefore: rem.before ? 1 : 0, reminderMorning: rem.morning ? 1 : 0, reminderMorningHour: Number(s.reminderMorningHour) })); }}>
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
          {field("bufferMinutes", "Buffer after every session (minutes)", "Blocks the studio after each booking, for cleanup and changeover.")}
          {field("holdMinutes", "Checkout hold (minutes)", "How long a customer's slot is held while they pay.")}
          {field("cancellationCutoffHours", "Free cancellation until (hours before)", "Cancel at least this early for a refund.")}
        </div>
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 12 }}>
          {field("overtimeRate", "Overtime rate per hour ($)", "Shown in the customer's consent wording.")}
          {field("overtimeThresholdMinutes", "Overtime starts after (minutes)", "Minutes into an extra hour before it is charged.")}
          {field("reminderCount", "Unpaid-charge reminders", "Sent to the customer, then the team is told.")}
          {field("reminderIntervalHours", "Hours between reminders", "")}
          {field("closeoutSanity", "Re-type the total over ($)", "At close-out, a charge above this must be re-entered to confirm.")}
          {field("dailySummaryHour", "Daily close-out summary at (hour, 0-23)", "One email listing the day's close-out charges.")}
        </div>
        <fieldset style={{ border: 0, padding: 0, margin: "16px 0 0" }}>
          <legend className="badge" style={{ padding: 0, marginBottom: 6 }}>Session reminders (emailed to the customer, once each)</legend>
          <div style={{ display: "grid", gap: 6, fontSize: 13 }}>
            <label style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={rem.five} onChange={(e) => setRem({ ...rem, five: e.target.checked })} /> 5 days before <span className="badge">(skipped if they booked less than 5 days ahead)</span></label>
            <label style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={rem.before} onChange={(e) => setRem({ ...rem, before: e.target.checked })} /> The day before, about 24 hours ahead <span className="badge">(skipped if they booked less than a day ahead)</span></label>
            <label style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={rem.morning} onChange={(e) => setRem({ ...rem, morning: e.target.checked })} /> The morning of the session <span className="badge">(only if they booked before that day)</span></label>
          </div>
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 8 }}>{field("reminderMorningHour", "Morning reminder goes out from (hour, 0-23)", "In studio time.")}</div>
        </fieldset>
        <label className="field" style={{ marginTop: 12 }}><span>Studio address</span><input value={s.studioAddress} maxLength={255} onChange={(e) => setS({ ...s, studioAddress: e.target.value })} placeholder="Where customers come" /><span className="badge">Shown on a customer's booking page and put in their calendar file.</span></label>
        <div style={{ marginTop: 12, display: "flex", gap: 10, alignItems: "center" }}><button className="primary" disabled={busy}>Save</button><Msg err={err} note={note} /></div>
      </form>
    </section>
  );
}

function Hours({ rules, onChange }: { rules: Rule[]; onChange: (r: Rule[]) => void }) {
  const upd = (i: number, patch: Partial<Rule>) => onChange(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div style={{ display: "grid", gap: 6 }}>
      {DAYS.map((name, day) => {
        const mine = rules.map((r, i) => ({ r, i })).filter((x) => x.r.day === day);
        return (
          <div key={day} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ width: 90, fontSize: 13 }}>{name}</span>
            {mine.length === 0 && <span className="badge">Closed</span>}
            {mine.map(({ r, i }) => (
              <span key={i} style={{ display: "inline-flex", gap: 4, alignItems: "center" }}>
                <input type="time" value={r.start} onChange={(e) => upd(i, { start: e.target.value })} aria-label={`${name} opens`} />
                <span className="badge">to</span>
                <input type="time" value={r.end} onChange={(e) => upd(i, { end: e.target.value })} aria-label={`${name} closes`} />
                <button type="button" className="icon-btn" aria-label={`Remove ${name} hours`} onClick={() => onChange(rules.filter((_, j) => j !== i))}><Icon name="x" size={14} /></button>
              </span>
            ))}
            <button type="button" className="linkbtn" onClick={() => onChange([...rules, { day, start: "09:00", end: "17:00" }])}>+ hours</button>
          </div>
        );
      })}
    </div>
  );
}

type CalChoice = { id: string; label: string; primary: boolean };
let calendarCache: { connected: boolean; error?: string; calendars: CalChoice[] } | null = null;
let calendarLoad: Promise<typeof calendarCache> | null = null;
// One request for the whole page: every studio card reads the same list of the account's calendars.
function loadCalendars() {
  if (!calendarLoad) calendarLoad = fetch("/api/google/calendars").then((r) => r.json()).then((d) => (calendarCache = d)).catch(() => (calendarCache = { connected: false, calendars: [] }));
  return calendarLoad;
}

// The studio's own Google calendar: picked from the connected account's calendars. Falls back to typing an ID if the list can't load.
function CalendarPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [list, setList] = useState<typeof calendarCache>(calendarCache);
  useEffect(() => { if (!calendarCache) loadCalendars().then(setList); }, []);
  const calendars = list?.calendars ?? [];
  const main = calendars.find((c) => c.primary);
  return (
    <label className="field"><span>Google calendar</span>
      {calendars.length > 0 ? (
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Main calendar{main ? ` (${main.label})` : ""}</option>
          {calendars.filter((c) => !c.primary).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          {value && !calendars.some((c) => c.id === value) && <option value={value}>{value}</option>}
        </select>
      ) : (
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={list === null ? "Loading calendars…" : "Calendar ID"} />
      )}
      <span className="badge">{list?.connected === false ? "Connect Google Calendar above to pick from your calendars." : list?.error ? `Couldn't load calendars: ${list.error}` : "Each studio needs its own calendar. Blank means the main one."}</span>
    </label>
  );
}

function RoomCard({ room }: { room?: Room }) {
  const blank = { name: "", code: "", description: "", hourly: "0.00", half: "0.00", full: "0.00", deposit: "100", notice: "12", step: "60", gcal: "", publicBookable: false, active: true };
  const init = room ? { name: room.name, code: room.code, description: room.description, hourly: money(room.hourlyRateCents), half: money(room.halfDayRateCents), full: money(room.fullDayRateCents), deposit: String(room.depositPercent), notice: String(room.minNoticeHours), step: String(room.sessionIncrementMinutes), gcal: room.googleCalendarId, publicBookable: room.publicBookable, active: room.active } : blank;
  const [f, setF] = useState(init);
  const [rules, setRules] = useState<Rule[]>(room?.rules ?? []);
  const [open, setOpen] = useState(!room);
  const { busy, err, note, run } = useSave();
  const set = (k: keyof typeof f, v: string | boolean) => setF({ ...f, [k]: v });
  const calendarField = () => <CalendarPicker value={String(f.gcal)} onChange={(v) => set("gcal", v)} />;
  const text = (k: keyof typeof f, label: string, extra?: string) => <label className="field"><span>{label}</span><input value={String(f[k])} onChange={(e) => set(k, e.target.value)} />{extra && <span className="badge">{extra}</span>}</label>;
  const body = () => ({ name: f.name, code: f.code, description: f.description, hourlyRateCents: cents(f.hourly), halfDayRateCents: cents(f.half), fullDayRateCents: cents(f.full), depositPercent: Number(f.deposit), minNoticeHours: Number(f.notice), sessionIncrementMinutes: Number(f.step), googleCalendarId: f.gcal, publicBookable: f.publicBookable, active: f.active, rules });

  return (
    <div className="vrow" style={{ display: "block", padding: 14, marginBottom: 0, opacity: room && !room.active ? 0.6 : 1 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <strong>{room ? room.name : "Add a studio"}</strong>
        {room && !room.active && <span className="status-pill s-on_hold">Off</span>}
        {room?.publicBookable && <span className="status-pill s-approved">Open to customers</span>}
        <span style={{ flex: 1 }} />
        {room && <button type="button" onClick={() => setOpen(!open)}>{open ? "Close" : "Edit"}</button>}
      </div>
      {open && (
        <form style={{ marginTop: 12, display: "grid", gap: 10 }} onSubmit={async (e) => { e.preventDefault(); const ok = await run(() => api(room ? `/api/studio/rooms/${room.id}` : "/api/studio/rooms", room ? "PATCH" : "POST", body()), room ? "Saved" : "Studio added"); if (ok && !room) { setF(blank); setRules([]); } }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10 }}>
            {text("name", "Name")}{text("code", "Short code")}
            {text("hourly", "Rate per hour ($)", "1 to 3 hours")}{text("half", "Half-day rate per hour ($)", "4 to 7 hours")}{text("full", "Full-day rate per hour ($)", "8+ hours")}
            {text("deposit", "Deposit (%)", "100 = paid in full at booking")}{text("notice", "Minimum notice (hours)")}{text("step", "Start times every (minutes)")}{calendarField()}
          </div>
          <label className="field"><span>Description</span><textarea rows={2} value={f.description} onChange={(e) => set("description", e.target.value)} /></label>
          <div style={{ display: "flex", gap: 20, flexWrap: "wrap", fontSize: 13 }}>
            <label style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={f.publicBookable} onChange={(e) => set("publicBookable", e.target.checked)} /> Open to customers (they can book it themselves, in a later phase)</label>
            <label style={{ display: "inline-flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={f.active} onChange={(e) => set("active", e.target.checked)} /> Active</label>
          </div>
          <div><span className="badge" style={{ display: "block", marginBottom: 6 }}>Weekly hours (when the studio can be booked)</span><Hours rules={rules} onChange={setRules} /></div>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}><button className="primary" disabled={busy || !f.name.trim()}>{room ? "Save studio" : "Add studio"}</button><Msg err={err} note={note} /></div>
        </form>
      )}
    </div>
  );
}


function Blackouts({ blackouts, rooms }: { blackouts: Blackout[]; rooms: Room[] }) {
  const [f, setF] = useState({ roomId: "", start: "", end: "", reason: "" });
  const { busy, err, note, run } = useSave();
  const nice = (s: string) => new Date(s.replace(" ", "T")).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  return (
    <div style={{ display: "grid", gap: 8, maxWidth: 860 }}>
      {blackouts.length === 0 && <p className="badge" style={{ margin: 0 }}>None coming up.</p>}
      {blackouts.map((b) => (
        <div key={b.id} className="vrow" style={{ marginBottom: 0 }}>
          <span><strong>{b.roomId ? rooms.find((r) => r.id === b.roomId)?.name ?? "A studio" : "All studios"}</strong> <span className="badge">{nice(b.startAt)} to {nice(b.endAt)}{b.reason ? `, ${b.reason}` : ""}</span></span>
          <button className="icon-btn" aria-label="Delete blackout" disabled={busy} onClick={() => run(() => api(`/api/studio/blackouts/${b.id}`, "DELETE"), "Removed")}><Icon name="x" size={16} /></button>
        </div>
      ))}
      <form className="vrow" style={{ display: "block", padding: 12, marginBottom: 0 }} onSubmit={async (e) => { e.preventDefault(); const ok = await run(() => api("/api/studio/blackouts", "POST", { roomId: f.roomId ? Number(f.roomId) : null, startAt: f.start.replace("T", " "), endAt: f.end.replace("T", " "), reason: f.reason }), "Blackout added"); if (ok) setF({ roomId: "", start: "", end: "", reason: "" }); }}>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
          <label className="field"><span>Studio</span><select value={f.roomId} onChange={(e) => setF({ ...f, roomId: e.target.value })}><option value="">All studios</option>{rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
          <label className="field"><span>From</span><input type="datetime-local" step={900} value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></label>
          <label className="field"><span>To</span><input type="datetime-local" step={900} value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></label>
          <label className="field" style={{ flex: "1 1 160px" }}><span>Reason <span className="badge">(optional)</span></span><input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></label>
          <button className="primary" disabled={busy || !f.start || !f.end}>Add blackout</button>
        </div>
        <div style={{ marginTop: 8 }}><Msg err={err} note={note} /></div>
      </form>
    </div>
  );
}

function PaymentsCard({ s }: { s: StripeStatus }) {
  const [view, setView] = useState<Mode>(s.mode);            // which mode's keys are shown and edited
  const [f, setF] = useState({ secret: "", publishable: "", webhook: "" });
  const { busy, err, note, run } = useSave();
  const k = s[view];
  const activeLabel = s.mode === "live" ? "Live" : "Test";
  const save = async () => {
    const ok = await run(() => api("/api/studio/payments", "PUT", { keys: { [view]: f } }), `${view === "live" ? "Live" : "Test"} keys saved`);
    if (ok) setF({ secret: "", publishable: "", webhook: "" });
  };
  const switchTo = async (mode: Mode) => {
    if (mode === s.mode) return;
    if (mode === "live" && !window.confirm("Switch to LIVE? Customers will be charged real money, and new bookings will use the live keys. Bookings already paid in test keep their test mode.")) return;
    await run(() => api("/api/studio/payments", "PUT", { mode }), `Now using ${mode === "live" ? "live" : "test"} keys`);
  };
  const row = (ok: boolean, label: string, hint: string, help: string) => <li style={{ display: "flex", gap: 8, alignItems: "baseline", fontSize: 13 }}><span className={`status-pill ${ok ? "s-approved" : "s-in_review"}`}>{ok ? "Set" : "Missing"}</span><span><strong>{label}</strong>{ok && hint ? <span className="badge"> ending {hint}</span> : null}<br /><span className="badge">{help}</span></span></li>;
  const seg = (m: Mode, text: string) => <button type="button" onClick={() => setView(m)} aria-pressed={view === m} style={{ fontWeight: view === m ? 700 : 400, background: view === m ? "#e5e7eb" : undefined }}>{text}</button>;
  return (
    <section className="csec">
      <div className="csec-head"><h2 className="csec-name">Payments (Stripe)</h2><span className={`status-pill ${s.mode === "live" ? "s-approved" : "s-in_review"}`}>{activeLabel} mode{s.mode === "test" ? ": no real money moves" : ""}</span></div>
      <div className="vrow" style={{ display: "block", padding: 16, maxWidth: 860 }}>
        <p className="badge" style={{ margin: "0 0 10px" }}>New bookings use <strong>{activeLabel.toLowerCase()}</strong> keys. Each booking stays in the mode it was paid in, so switching never breaks a refund or payment link already out.</p>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", margin: "0 0 12px" }}>
          <span className="badge">Active:</span>
          <button type="button" disabled={busy || s.mode === "test"} onClick={() => switchTo("test")}>Use test</button>
          <button type="button" disabled={busy || s.mode === "live" || !s.live.secretSet} onClick={() => switchTo("live")}>Use live</button>
          {!s.live.secretSet && <span className="badge">Save live keys first to switch to live.</span>}
        </div>
        <div style={{ display: "flex", gap: 6, margin: "0 0 12px" }}>{seg("test", "Test keys")}{seg("live", "Live keys")}</div>
        <ul style={{ listStyle: "none", padding: 0, margin: "0 0 12px", display: "grid", gap: 8 }}>
          {row(k.secretSet, "Secret key", k.secretHint, "Server side. Never shown again after saving.")}
          {row(k.publishableSet, "Publishable key", k.publishableHint, "Used by the card form on the booking page.")}
          {row(k.webhookSet, "Webhook signing secret", k.webhookHint, "From the webhook endpoint in this same Stripe mode. Without it payments can't confirm.")}
        </ul>
        <form onSubmit={(e) => { e.preventDefault(); save(); }} style={{ display: "grid", gap: 10, maxWidth: 560 }}>
          <label className="field"><span>Secret key <span className="badge">{k.secretSet ? "(leave blank to keep)" : ""}</span></span><input type="password" autoComplete="off" placeholder={view === "live" ? "sk_live_…" : "sk_test_…"} value={f.secret} onChange={(e) => setF({ ...f, secret: e.target.value })} /></label>
          <label className="field"><span>Publishable key</span><input autoComplete="off" placeholder={view === "live" ? "pk_live_…" : "pk_test_…"} value={f.publishable} onChange={(e) => setF({ ...f, publishable: e.target.value })} /></label>
          <label className="field"><span>Webhook signing secret</span><input type="password" autoComplete="off" placeholder="whsec_…" value={f.webhook} onChange={(e) => setF({ ...f, webhook: e.target.value })} /></label>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <button className="primary" disabled={busy || !(f.secret || f.publishable || f.webhook)}>Save {view} keys</button>
            <Msg err={err} note={note} />
          </div>
        </form>
        <p className="badge" style={{ margin: "14px 0 0" }}>In Stripe, switch the dashboard to {view === "live" ? "live" : "test"} mode, then add a webhook endpoint at <strong>{s.webhookUrl}</strong> for <em>payment_intent.succeeded</em>, <em>payment_intent.payment_failed</em> and <em>charge.refunded</em>. Copy its signing secret into the {view} field above. Test and live each have their own endpoint and secret.</p>
        {s.mode === "live" && <p className="err" style={{ margin: "10px 0 0" }}>Live mode is on. Real cards are charged.</p>}
      </div>
    </section>
  );
}

function AddonRow({ addon }: { addon?: Addon }) {
  const blank = { name: "", price: "0.00", description: "", active: true, sortOrder: "0" };
  const [f, setF] = useState(addon ? { name: addon.name, price: money(addon.priceCents), description: addon.description, active: addon.active, sortOrder: String(addon.sortOrder) } : blank);
  const { busy, err, note, run } = useSave();
  return (
    <form className="vrow" style={{ display: "block", padding: 12, marginBottom: 0, opacity: addon && !addon.active ? 0.6 : 1 }}
      onSubmit={async (e) => { e.preventDefault(); const ok = await run(() => api(addon ? `/api/studio/addons/${addon.id}` : "/api/studio/addons", addon ? "PATCH" : "POST", { name: f.name, priceCents: cents(f.price), description: f.description, active: f.active, sortOrder: Number(f.sortOrder) }), addon ? "Saved" : "Add-on added"); if (ok && !addon) setF(blank); }}>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
        <label className="field" style={{ flex: "1 1 180px" }}><span>{addon ? "Name" : "New add-on"}</span><input value={f.name} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Name" /></label>
        <label className="field" style={{ width: 110 }}><span>Price ($)</span><input inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></label>
        <label className="field" style={{ flex: "2 1 220px" }}><span>Description</span><input value={f.description} maxLength={255} onChange={(e) => setF({ ...f, description: e.target.value })} /></label>
        <label style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 13, paddingBottom: 8 }}><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>
        <button className="primary" disabled={busy || !f.name.trim()}>{addon ? "Save" : "Add"}</button>
      </div>
      <div style={{ marginTop: 6 }}><Msg err={err} note={note} /></div>
    </form>
  );
}

type GStatus = { configured: boolean; validClientId: boolean; connected: boolean; redirectUri: string; lastError: string | null; defaultCalendarId: string; calendars: { id: string; label: string; status: string; error: string | null }[] };
const NOTICE: Record<string, { ok: boolean; text: string }> = { connected: { ok: true, text: "Google Calendar is connected." }, state: { ok: false, text: "That connection attempt expired or didn't come from you. Try again." }, error: { ok: false, text: "Google couldn't connect. The reason is shown below." } };

function GoogleCard({ notice }: { notice: string }) {
  const [s, setS] = useState<GStatus | null>(null);
  const [cal, setCal] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const load = () => fetch("/api/google/status").then((r) => r.json()).then((d: GStatus) => { setS(d); setCal(d.defaultCalendarId === "primary" ? "" : d.defaultCalendarId); }).catch(() => setErr("Couldn't load the Google status."));
  useEffect(() => { load(); }, []);
  async function act(fn: () => Promise<Response>, done: string) {
    setBusy(true); setErr(""); setNote("");
    const r = await fn(); const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(d.error ?? "Something went wrong"); return null; }
    setNote(done); load(); return d;
  }
  const post = (url: string, body?: object) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const n = NOTICE[notice];
  const pill = (st: string) => <span className={`status-pill ${st === "ok" ? "s-approved" : st === "unreadable" ? "s-in_review" : "s-on_hold"}`}>{st === "ok" ? "Readable" : st === "unreadable" ? "Can't read: slots blocked" : st === "pending" ? "Checking" : "Not connected"}</span>;
  return (
    <section className="csec">
      <div className="csec-head"><h2 className="csec-name">Google Calendar</h2>{s && <span className={`status-pill ${s.connected ? "s-approved" : "s-on_hold"}`}>{s.connected ? "Connected" : "Not connected"}</span>}</div>
      <div className="vrow" style={{ display: "block", padding: 16, maxWidth: 860 }}>
        {n && <p className={n.ok ? "badge" : "err"} role="status" style={{ marginTop: 0 }}>{n.text}</p>}
        <p className="badge" style={{ marginTop: 0 }}>Confirmed bookings go on the studio&apos;s calendar and outside events on the studio's calendar block those times from being booked.</p>
        {s && !s.configured && <p className="err">Google isn&apos;t set up on the server yet. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (see the example env file), then add this redirect address to your Google Cloud OAuth client: <strong>{s.redirectUri}</strong></p>}
        {s && s.configured && !s.validClientId && <p className="err">GOOGLE_CLIENT_ID doesn&apos;t look like a Google OAuth client ID. It should end in .apps.googleusercontent.com.</p>}
        {s?.lastError && <p className="err" role="alert">Last problem: {s.lastError}</p>}
        {s && s.configured && (
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", margin: "8px 0" }}>
            {!s.connected
              ? <button className="primary" disabled={busy || !s.validClientId} onClick={async () => { const d = await act(() => post("/api/google/connect"), ""); if (d?.url) window.location.href = d.url; }}>Connect Google Calendar</button>
              : <button className="danger" disabled={busy} onClick={() => { if (confirm("Disconnect Google Calendar? Bookings stop syncing, and outside events stop blocking times.")) act(() => post("/api/google/disconnect"), "Disconnected."); }}>Disconnect</button>}
            <span className="badge">Redirect address for your Google Cloud client: {s.redirectUri}</span>
          </div>
        )}
        {s?.connected && (
          <>
            <form style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end", margin: "12px 0" }} onSubmit={(e) => { e.preventDefault(); act(() => fetch("/api/studio/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ googleCalendarId: cal }) }), "Saved"); }}>
              <label className="field" style={{ flex: "1 1 260px" }}><span>Default calendar</span><input value={cal} onChange={(e) => setCal(e.target.value)} placeholder="primary (the connected account's own calendar)" /><span className="badge">Used by any studio without its own calendar ID.</span></label>
              <button className="primary" disabled={busy}>Save</button>
            </form>
            <h3 style={{ fontSize: 13, margin: "16px 0 6px" }}>Calendars the studio depends on</h3>
            <div style={{ display: "grid", gap: 6 }}>
              {s.calendars.map((c) => <div key={c.id} style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap", fontSize: 13 }}>{pill(c.status)}<strong>{c.label}</strong><span className="badge">{c.id}</span>{c.error && <span className="err">{c.error}</span>}</div>)}
              {s.calendars.length === 0 && <span className="badge">Add a studio first.</span>}
            </div>
            <button style={{ marginTop: 10 }} onClick={load}>Check again</button>
          </>
        )}
        <div style={{ marginTop: 8, display: "flex", gap: 10 }}>{note && <span className="badge" role="status">{note}</span>}{err && <span className="err" role="alert">{err}</span>}</div>
      </div>
    </section>
  );
}
