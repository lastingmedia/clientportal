"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { Field } from "@/lib/onboarding";
import { Icon } from "./icons";
import { DayCalendar } from "./booking-flow";

// A label may link a phrase with [words](https://…); this shows it as a real link.
function Label({ text }: { text: string }) {
  const parts = text.split(/(\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g);
  return <>{parts.map((p, i) => {
    const m = p.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    return m ? <a key={i} href={m[2]} target="_blank" rel="noopener noreferrer" style={{ color: "inherit", textDecoration: "underline" }}>{m[1]}</a> : <span key={i}>{p}</span>;
  })}</>;
}

// After a client saves: if nothing is left for them to fill in, take them to the home page. Otherwise just refresh this page.
async function afterClientSave(router: ReturnType<typeof useRouter>) {
  const d = await fetch("/api/me/setup", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (d && d.pending === 0) window.location.assign("/");
  else router.refresh();
}

// The kickoff step: the client picks a day on the calendar, then a time, and the call goes on the team's calendar.
const clockLabel = (s: string) => { const h = Number(s.slice(11, 13)); return `${h % 12 || 12}:${s.slice(14, 16)} ${h < 12 ? "AM" : "PM"}`; };
const dayLabel = (s: string) => new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10))).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
function KickoffPicker({ clientId }: { clientId: string }) {
  const router = useRouter();
  const [slots, setSlots] = useState<{ start: string; label: string }[] | null>(null);
  const [connected, setConnected] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [day, setDay] = useState("");
  const [start, setStart] = useState("");
  const [month, setMonth] = useState("");
  useEffect(() => {
    fetch(`/api/onboarding/kickoff/slots?clientId=${encodeURIComponent(clientId)}`).then((r) => r.json()).then((d) => {
      setConnected(d.connected !== false);
      setSlots(d.slots ?? []);
      if (d.slots?.[0]) setMonth(d.slots[0].start.slice(0, 7));
    }).catch(() => setSlots([]));
  }, [clientId]);
  if (slots === null) return <p className="badge" style={{ margin: 0 }}>Loading times…</p>;
  if (!connected) return <p className="badge" style={{ margin: 0 }}>We&apos;ll be in touch to arrange your kickoff call.</p>;
  if (slots.length === 0) return <p className="badge" style={{ margin: 0 }}>No free times in the next two weeks. We&apos;ll be in touch to arrange your call.</p>;
  const open = new Set(slots.map((x) => x.start.slice(0, 10)));
  const last = slots[slots.length - 1].start.slice(0, 7);
  const today = (() => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`; })();
  const times = slots.filter((x) => x.start.slice(0, 10) === day);
  async function book() {
    setBusy(true); setErr(null);
    const r = await fetch("/api/onboarding/kickoff/book", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId, start }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(d.error ?? "Couldn't book that time."); return; }
    await afterClientSave(router);
  }
  return (
    <div style={{ display: "grid", gap: 12, maxWidth: 360 }}>
      <span className="badge">Pick a day for your one-hour call. Times are Central time.</span>
      <DayCalendar month={month} onMonth={setMonth} open={open} selected={day} today={today} lastMonth={last}
        onPick={(d) => { setDay(d); setStart(""); }} />
      {day && (
        <div style={{ display: "grid", gap: 10 }}>
          <label className="field"><span>Time on {dayLabel(day)}</span>
            <select value={start} onChange={(e) => setStart(e.target.value)}>
              <option value="">Choose a time</option>
              {times.map((x) => <option key={x.start} value={x.start}>{clockLabel(x.start)}</option>)}
            </select>
          </label>
          <div><button className="primary" disabled={busy || !start} onClick={book}>{busy ? "Booking…" : "Book this time"}</button></div>
        </div>
      )}
      {err && <span className="err" role="alert">{err}</span>}
    </div>
  );
}

export type StepView = {
  key: string; title: string; description: string; kind: "form" | "team"; fields?: Field[];
  status: "pending" | "done"; answers: Record<string, string | boolean>; completedAt: number | null; completedBy: string | null;
};

export default function OnboardingView({ clientId, steps, admin }: { clientId: string; steps: StepView[]; admin: boolean }) {
  const router = useRouter();
  const [drafts, setDrafts] = useState<Record<string, Record<string, string | boolean>>>(() => Object.fromEntries(steps.map((s) => [s.key, { ...s.answers }])));
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState("");

  async function save(step: StepView, body: { answers?: Record<string, string | boolean>; done?: boolean }, note: string) {
    setBusy(step.key); setErr((e) => ({ ...e, [step.key]: "" })); setSaved("");
    const r = await fetch(`/api/clients/${clientId}/onboarding/${step.key}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    setBusy("");
    if (!r.ok) { setErr((e) => ({ ...e, [step.key]: d.error ?? "Something went wrong" })); return; }
    setSaved(`${step.key}:${note}`);
    // a step that was already done is just being edited: stay where they are
    if (admin || step.status === "done") router.refresh(); else await afterClientSave(router);
  }
  const set = (step: string, key: string, v: string | boolean) => setDrafts((d) => ({ ...d, [step]: { ...d[step], [key]: v } }));

  return (
    <div style={{ display: "grid", gap: 10, maxWidth: 680 }}>
      {steps.map((s) => {
        const done = s.status === "done";
        const mine = drafts[s.key] ?? {};
        return (
          <section key={s.key} className="vrow" style={{ display: "block", padding: "14px 16px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span aria-hidden style={{ display: "inline-flex", width: 22, height: 22, borderRadius: 999, alignItems: "center", justifyContent: "center", border: "1px solid var(--line-2)", color: done ? "var(--ok)" : "transparent" }}><Icon name="check" size={14} /></span>
              <strong style={{ fontSize: 14 }}>{s.title}</strong>
              <span className={`status-pill ${done ? "active" : "invited"}`}>{done ? "Done" : s.key === "kickoff" && !admin ? "Choose a time" : s.kind === "team" ? "We're on it" : "To do"}</span>
              <span className="spacer" style={{ flex: 1 }} />
              {admin && (s.kind === "team"
                ? <button disabled={busy === s.key} onClick={() => save(s, { done: !done }, "")}>{done ? "Reopen" : "Mark done"}</button>
                : done && <button disabled={busy === s.key} onClick={() => save(s, { done: false }, "")}>Reopen</button>)}
            </div>
            <p className="badge" style={{ margin: "6px 0 0 32px" }}>{s.description}</p>
            {s.key === "kickoff" && !admin && !done && <div style={{ margin: "10px 0 0 32px" }}><KickoffPicker clientId={clientId} /></div>}

            {s.kind === "form" && (
              <div style={{ margin: "10px 0 0 32px", display: "grid", gap: 10 }}>
                {(s.fields ?? []).map((f) => {
                  if (f.type === "logo") {
                    const up = mine[f.key] === true;
                    return (
                      <div key={f.key} style={{ display: "grid", gap: 6 }}>
                        <span>{f.label}{up ? <span className="badge"> (uploaded)</span> : <span className="badge"> (not uploaded yet)</span>}</span>
                        <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" aria-label={f.label} disabled={busy === s.key}
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            setBusy(s.key); setErr((x) => ({ ...x, [s.key]: "" }));
                            const fd = new FormData();
                            fd.append("file", file);
                            const r = await fetch(`/api/clients/${clientId}/logo`, { method: "POST", body: fd });
                            const d = await r.json().catch(() => ({}));
                            setBusy("");
                            if (!r.ok) { setErr((x) => ({ ...x, [s.key]: d.error ?? "Couldn't upload that logo" })); return; }
                            set(s.key, f.key, true);
                            router.refresh();
                          }} />
                        {f.help && <span className="badge">{f.help}</span>}
                      </div>
                    );
                  }
                  if (f.type === "consent") {
                    return (
                      <label key={f.key} style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13 }}>
                        <input type="checkbox" checked={mine[f.key] === true} onChange={(e) => set(s.key, f.key, e.target.checked)} style={{ marginTop: 3 }} />
                        <span><Label text={f.label} />{f.help && <span className="badge" style={{ display: "block" }}>{f.help}</span>}</span>
                      </label>
                    );
                  }
                  const val = typeof mine[f.key] === "string" ? (mine[f.key] as string) : "";
                  return (
                    <label key={f.key} className="field">
                      <span>{f.label}{!f.required && <span className="badge"> (optional)</span>}</span>
                      {f.type === "textarea"
                        ? <textarea rows={3} value={val} maxLength={f.max ?? 2000} onChange={(e) => set(s.key, f.key, e.target.value)} />
                        : <input value={val} maxLength={f.max ?? 300} onChange={(e) => set(s.key, f.key, e.target.value)} />}
                      {f.help && <span className="badge">{f.help}</span>}
                    </label>
                  );
                })}
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  {admin
                    ? <>
                        <button className="primary" disabled={busy === s.key} onClick={() => save(s, { answers: mine }, "Saved")}>Save changes</button>
                        {done
                          ? <button disabled={busy === s.key} onClick={() => save(s, { done: false }, "Reopened")}>Reopen</button>
                          : <button disabled={busy === s.key} onClick={() => save(s, { answers: mine, done: true }, "Marked complete")}>Mark complete</button>}
                      </>
                    : done
                      ? <button className="primary" disabled={busy === s.key} onClick={() => save(s, { answers: mine }, "Saved")}>Save changes</button>
                      : <>
                          <button className="primary" disabled={busy === s.key} onClick={() => save(s, { answers: mine, done: true }, "Completed")}>Mark complete</button>
                          <button disabled={busy === s.key} onClick={() => save(s, { answers: mine }, "Saved")}>Save for later</button>
                        </>}
                    {saved.startsWith(`${s.key}:`) && saved.length > s.key.length + 1 && <span className="badge" role="status">{saved.slice(s.key.length + 1)}</span>}
                </div>
              </div>
            )}
            {s.kind === "team" && done && s.completedAt && <p className="badge" style={{ margin: "6px 0 0 32px" }}>Done {new Date(s.completedAt).toLocaleDateString()}</p>}
            {err[s.key] && <span className="err" role="alert" style={{ display: "block", margin: "8px 0 0 32px" }}>{err[s.key]}</span>}
          </section>
        );
      })}
    </div>
  );
}
