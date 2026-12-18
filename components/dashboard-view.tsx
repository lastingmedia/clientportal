"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { DELIVERABLE_STATUSES, STAGES, fmtDate, isOverdue, statusOf } from "@/lib/dashboard-meta";
import { Icon } from "./icons";
import ChatLauncher from "./chat-launcher";

export type DeliverableView = { id: string; title: string; dueDate: string | null; status: string };
export type UpdateView = { id: string; body: string; by: string; createdAt: number };
export type DashboardProject = { id: string; name: string; client: string | null; stage: string; startDate: string | null; dueDate: string | null; total: number; approved: number; reviewHref: string | null };

// One project's dashboard. The team (admin) edits everything; a client's person reads it and approves what is ready.
export default function DashboardView({ project, deliverables, updates, admin, chat }: { project: DashboardProject; deliverables: DeliverableView[]; updates: UpdateView[]; admin: boolean; chat: { clientId: string; open: boolean; messages: import("./chat-thread").ThreadMessage[]; hours: string } | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [note, setNote] = useState("");
  const base = `/api/projects/${project.id}`;
  const stageIdx = STAGES.findIndex((s) => s.key === project.stage);
  const pct = project.total ? Math.round((project.approved / project.total) * 100) : 0;
  const ready = deliverables.filter((d) => d.status === "ready");

  async function call(url: string, method: string, body?: object): Promise<boolean> {
    setBusy(true); setErr(""); setNotice("");
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(d.error ?? "Something went wrong"); return false; }
    router.refresh();
    return true;
  }

  return (
    <>
      <div className="client-head">
        <div style={{ minWidth: 0 }}>
          <h1>{project.name}</h1>
          {project.client && admin && <p className="badge" style={{ margin: "4px 0 0" }}>{project.client}</p>}
        </div>
        <span className="spacer" />
        {project.reviewHref && <Link href={project.reviewHref} className="btn-like btn-ico"><Icon name="assets" size={16} />Open files</Link>}
      </div>

      {!admin && ready.length > 0 && (
        <div className="banner" style={{ borderRadius: 9, border: "1px solid rgba(245, 165, 36, 0.35)", margin: "0 0 18px" }} role="status">
          {ready.length} {ready.length === 1 ? "deliverable is" : "deliverables are"} ready for your review: {ready.map((d) => d.title).join(", ")}.
        </div>
      )}

      {chat && (
        <section className="csec" aria-label="Message your team">
          <div className="csec-head"><h2 className="csec-name">Message your team</h2></div>
          <p className="badge" style={{ margin: "0 0 10px" }}>Keep project questions and decisions in one place. Your Lasting Media team can see this conversation.</p>
          <ChatLauncher chat={chat} />
        </section>
      )}

      <section className="csec">
        <div className="csec-head"><h2 className="csec-name">Where things stand</h2></div>
        <ol style={{ display: "flex", gap: 6, listStyle: "none", padding: 0, margin: "0 0 14px", flexWrap: "wrap" }} aria-label="Project stage">
          {STAGES.map((s, i) => {
            const current = i === stageIdx, past = i < stageIdx;
            const style = { display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 12px", borderRadius: 999, fontSize: 13, border: `1px solid ${current ? "var(--accent)" : "var(--line-2)"}`, background: current ? "var(--panel-3)" : "transparent", color: current ? "inherit" : past ? "var(--ok)" : "var(--dim)", fontWeight: current ? 600 : 400 } as const;
            return (
              <li key={s.key}>
                {admin
                  ? <button style={style} aria-current={current ? "step" : undefined} disabled={busy} onClick={() => call(`${base}/dashboard`, "PATCH", { stage: s.key })}>{past && <Icon name="check" size={13} />}{s.label}</button>
                  : <span style={style} aria-current={current ? "step" : undefined}>{past && <Icon name="check" size={13} />}{s.label}</span>}
              </li>
            );
          })}
        </ol>
        <div style={{ display: "flex", gap: 24, flexWrap: "wrap", fontSize: 13, marginBottom: 14 }}>
          {([["Start", "startDate", project.startDate], ["Due", "dueDate", project.dueDate]] as const).map(([label, key, value]) => (
            <label key={key} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <span className="badge">{label}</span>
              {admin
                ? <input type="date" key={value ?? "none"} defaultValue={value ?? ""} disabled={busy} onChange={(e) => call(`${base}/dashboard`, "PATCH", { [key]: e.target.value || null })} />
                : <strong>{value ? fmtDate(value) : "To be set"}</strong>}
            </label>
          ))}
        </div>
        <div style={{ maxWidth: 420 }}>
          <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Deliverables approved"><i style={{ width: `${pct}%` }} /></div>
          <span className="badge" style={{ display: "block", marginTop: 6 }}>{project.total ? `${project.approved} of ${project.total} deliverables approved` : "No deliverables yet"}</span>
        </div>
      </section>

      <section className="csec">
        <div className="csec-head"><h2 className="csec-name">Deliverables</h2><span className="badge">{deliverables.length}</span></div>
        {deliverables.length === 0 && <p className="badge" style={{ margin: "0 0 10px" }}>{admin ? "Nothing here yet. Add the first deliverable below." : "Your deliverables will appear here."}</p>}
        <div style={{ display: "grid", gap: 6, maxWidth: 720, marginBottom: 12 }}>
          {deliverables.map((d) => {
            const st = statusOf(d.status);
            const late = isOverdue(d.dueDate, d.status);
            return (
              <div key={d.id} className="vrow" style={{ marginBottom: 0, gap: 10, flexWrap: "wrap" }}>
                <span style={{ minWidth: 0, flex: "1 1 220px" }}><strong>{d.title}</strong>
                  {d.dueDate && !admin && <span className="badge" style={late ? { color: "var(--warn)", marginLeft: 8 } : { marginLeft: 8 }}>{late ? "Overdue, was due " : "Due "}{fmtDate(d.dueDate)}</span>}
                </span>
                {admin ? (
                  <>
                    <input type="date" aria-label={`Due date for ${d.title}`} key={d.dueDate ?? "none"} defaultValue={d.dueDate ?? ""} disabled={busy} style={late ? { borderColor: "var(--warn)" } : undefined} onChange={(e) => call(`${base}/deliverables/${d.id}`, "PATCH", { dueDate: e.target.value || null })} />
                    <select aria-label={`Status of ${d.title}`} value={d.status} disabled={busy} onChange={(e) => call(`${base}/deliverables/${d.id}`, "PATCH", { status: e.target.value })}>
                      {DELIVERABLE_STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                    </select>
                    <button className="icon-btn" aria-label={`Delete ${d.title}`} disabled={busy} onClick={() => { if (confirm(`Delete "${d.title}"?`)) call(`${base}/deliverables/${d.id}`, "DELETE"); }}><Icon name="x" size={16} /></button>
                  </>
                ) : (
                  <>
                    <span className={`status-pill ${st.cls}`}>{st.label}</span>
                    {d.status === "ready" && <button className="primary" disabled={busy} onClick={async () => { if (await call(`${base}/deliverables/${d.id}`, "PATCH", { status: "approved" })) setNotice(`Approved “${d.title}”.`); }}>Approve</button>}
                  </>
                )}
              </div>
            );
          })}
        </div>
        {admin && (
          <form className="linkbox" style={{ maxWidth: 720 }} onSubmit={async (e) => { e.preventDefault(); if (title.trim() && await call(`${base}/deliverables`, "POST", { title, dueDate: due || null })) { setTitle(""); setDue(""); } }}>
            <input value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} placeholder="New deliverable, e.g. Rough cut" aria-label="New deliverable" />
            <input type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="Due date" style={{ flex: "none" }} />
            <button className="primary" disabled={busy || !title.trim()}>Add</button>
          </form>
        )}
      </section>

      <section className="csec">
        <div className="csec-head"><h2 className="csec-name">Updates</h2></div>
        {admin && (
          <form style={{ maxWidth: 720, marginBottom: 14, display: "grid", gap: 8 }} onSubmit={async (e) => { e.preventDefault(); if (note.trim() && await call(`${base}/updates`, "POST", { body: note })) setNote(""); }}>
            <textarea rows={2} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="A short note for the client, e.g. Rough cut lands Thursday" aria-label="New update" />
            <div><button className="primary" disabled={busy || !note.trim()}>Post update</button></div>
          </form>
        )}
        {updates.length === 0 && <p className="badge" style={{ margin: 0 }}>No updates yet.</p>}
        <div style={{ display: "grid", gap: 8, maxWidth: 720 }}>
          {updates.map((u) => (
            <div key={u.id} className="vrow" style={{ display: "block", marginBottom: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <strong style={{ fontSize: 13 }}>{u.by}</strong><span className="badge">{new Date(u.createdAt).toLocaleDateString()}</span>
                <span style={{ flex: 1 }} />
                {admin && <button className="icon-btn" aria-label="Delete update" disabled={busy} onClick={() => call(`${base}/updates/${u.id}`, "DELETE")}><Icon name="x" size={16} /></button>}
              </div>
              <div style={{ whiteSpace: "pre-wrap", marginTop: 4 }}>{u.body}</div>
            </div>
          ))}
        </div>
      </section>
      {notice && <span role="status" style={{ display: "block", color: "var(--ok)", marginTop: 12 }}>{notice}</span>}
      {err && <span className="err" role="alert" style={{ display: "block", marginTop: 8 }}>{err}</span>}
    </>
  );
}
