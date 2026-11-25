"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Field } from "@/lib/onboarding";
import { Icon } from "./icons";

export type StepView = {
  key: string; title: string; description: string; kind: "form" | "team"; fields?: Field[];
  status: "pending" | "done"; answers: Record<string, string | boolean>; completedAt: number | null; completedBy: string | null;
};

// The onboarding checklist for one client. The client's people fill the forms in; the team (admin) reads the answers,
// ticks off the steps that are theirs, and can reopen anything.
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
    setSaved(`${step.key}:${note}`); router.refresh();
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
              <span className={`status-pill ${done ? "active" : "invited"}`}>{done ? "Done" : s.kind === "team" ? "We're on it" : "To do"}</span>
              <span className="spacer" style={{ flex: 1 }} />
              {admin && (s.kind === "team"
                ? <button disabled={busy === s.key} onClick={() => save(s, { done: !done }, "")}>{done ? "Reopen" : "Mark done"}</button>
                : done && <button disabled={busy === s.key} onClick={() => save(s, { done: false }, "")}>Reopen</button>)}
            </div>
            <p className="badge" style={{ margin: "6px 0 0 32px" }}>{s.description}</p>

            {s.kind === "form" && (
              <div style={{ margin: "10px 0 0 32px", display: "grid", gap: 10 }}>
                {(s.fields ?? []).map((f) => {
                  if (admin) {
                    const v = s.answers[f.key];
                    return (
                      <div key={f.key}>
                        <span className="badge">{f.label}</span>
                        <div style={{ whiteSpace: "pre-wrap", fontSize: 13 }}>{f.type === "consent" ? (v === true ? "Yes, opted in" : "No") : (typeof v === "string" && v) || <span className="badge">Not answered</span>}</div>
                      </div>
                    );
                  }
                  if (f.type === "consent") {
                    return (
                      <label key={f.key} style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13 }}>
                        <input type="checkbox" checked={mine[f.key] === true} onChange={(e) => set(s.key, f.key, e.target.checked)} style={{ marginTop: 3 }} />
                        <span>{f.label}{f.help && <span className="badge" style={{ display: "block" }}>{f.help}</span>}</span>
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
                {!admin && (
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    {done
                      ? <button className="primary" disabled={busy === s.key} onClick={() => save(s, { answers: mine }, "Saved")}>Save changes</button>
                      : <>
                          <button className="primary" disabled={busy === s.key} onClick={() => save(s, { answers: mine, done: true }, "Completed")}>Mark complete</button>
                          <button disabled={busy === s.key} onClick={() => save(s, { answers: mine }, "Saved")}>Save for later</button>
                        </>}
                    {saved.startsWith(`${s.key}:`) && saved.length > s.key.length + 1 && <span className="badge" role="status">{saved.slice(s.key.length + 1)}</span>}
                  </div>
                )}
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
