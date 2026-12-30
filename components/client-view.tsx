"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Avatar from "./avatar";
import { featureOn } from "@/lib/features";
import ClientDetailsForm from "./client-details-form";
import { Icon } from "./icons";
import type { BookingView } from "@/lib/studio/bookings";
import Menu from "./menu";
import Modal from "./modal";
import OnboardingView, { type StepView } from "./onboarding-view";
import ProjectCard, { type P } from "./project-card";
import ProjectDetailsDialog, { type ClientOption } from "./project-details-dialog";

type Client = { id: string; name: string; internal: boolean; archived: boolean; notes: string | null; clientType?: string; projects: number; people: number; logoUrl: string | null; slackWebhook?: string | null };
type Person = { email: string; name: string | null; status: string; avatarUrl: string | null };
const parse = (s: string) => s.split(/[\s,;]+/).filter(Boolean);

// One client: its people (who see every project below) and its projects.
type Service = { key: string; label: string; description: string; built: boolean; on: boolean };
export default function ClientView({ client, services, onboarding, members, projects, others, mode = "overview", bookings = [] }: { mode?: "overview" | "settings"; bookings?: BookingView[]; client: Client; services: Service[]; onboarding: { steps: StepView[]; done: number; total: number }; members: Person[]; projects: P[]; others: ClientOption[] }) {
  const router = useRouter();
  const [dialog, setDialog] = useState<null | "project" | { edit: P } | "delete">(null);
  const [emails, setEmails] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");

  async function call(url: string, method: string, body?: object) {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error ?? "Something went wrong");
    return d;
  }
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(""); setNote(""); try { await fn(); } catch (e) { setErr((e as Error).message); } setBusy(false); };

  const add = () => run(async () => {
    const d = await call(`/api/clients/${client.id}/members`, "POST", { emails: parse(emails) });
    setEmails(""); router.refresh();
    const skipped = (d.skipped ?? []) as string[];
    setNote(`${d.added.length ? `Invited ${d.added.length} ${d.added.length === 1 ? "person" : "people"}. ` : ""}${skipped.length ? `${skipped.join(", ")} ${skipped.length === 1 ? "is" : "are"} on your team already, who see everything.` : ""}`);
  });

  return (
    <>
      <div className="client-head">
        {client.logoUrl && <span className="client-logo">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={client.logoUrl} alt="" /></span>}
        <div style={{ minWidth: 0 }}>
          <h1>{client.name} {client.internal && <span className="pill" style={{ verticalAlign: "middle" }}>Team only</span>}{client.archived && <span className="pill" style={{ verticalAlign: "middle", marginLeft: 6 }}>Archived</span>}</h1>
          {client.notes && <p className="badge" style={{ margin: "6px 0 0", whiteSpace: "pre-wrap" }}>{client.notes}</p>}
        </div>
        <span className="spacer" />
        {mode === "overview" ? (
          <>
            <Link href={`/client/${client.id}/settings`} className="btn-like btn-ico"><Icon name="settings" size={16} />Settings</Link>
            <button className="primary btn-ico" onClick={() => setDialog("project")}><Icon name="plus" size={16} />New Project</button>
          </>
        ) : (
          <>
            <Link href={`/client/${client.id}`} className="btn-like btn-ico">&larr; Overview</Link>
          </>
        )}
      </div>

      {mode === "settings" && <ClientDetailsForm client={client} />}
      {mode === "settings" && !client.internal && (
        <section id="services" className="csec">
          <div className="csec-head"><h2 className="csec-name">Services</h2><span className="badge">What {client.name}&apos;s people can use. Switching Review off hides all of its files from them.</span></div>
          <div style={{ display: "grid", gap: 6, maxWidth: 620 }}>
            {services.map((s) => (
              <label key={s.key} className="vrow" style={{ marginBottom: 0, opacity: s.built ? 1 : 0.55, cursor: s.built ? "pointer" : "default" }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                  <input type="checkbox" checked={s.on} disabled={busy || !s.built} aria-label={s.label}
                    onChange={(e) => run(async () => { await call(`/api/clients/${client.id}`, "PATCH", { services: services.filter((x) => (x.key === s.key ? e.target.checked : x.on)).map((x) => x.key) }); router.refresh(); })} />
                  <span><strong>{s.label}</strong>{!s.built && <span className="badge"> Coming soon</span>}<br /><span className="badge">{s.description}</span></span>
                </span>
              </label>
            ))}
          </div>
        </section>
      )}

      {mode === "settings" && !client.internal && featureOn("onboarding") && onboarding.total > 0 && (
        <section id="onboarding" className="csec">
          <div className="csec-head"><h2 className="csec-name">Client profile</h2><span className="badge">{onboarding.done} of {onboarding.total} complete</span></div>
          <OnboardingView clientId={client.id} steps={onboarding.steps} admin />
        </section>
      )}

      {mode === "settings" && !client.internal && (
        <section id="people" className="csec">
          <div className="csec-head"><h2 className="csec-name">People</h2><span className="badge">Everyone here sees all of {client.name}&apos;s projects, including new ones.</span></div>
          {members.length === 0 && <p className="badge" style={{ margin: "0 0 10px" }}>No one yet. Add the contacts at {client.name} below.</p>}
          <div style={{ display: "grid", gap: 6, maxWidth: 620, marginBottom: 12 }}>
            {members.map((m) => (
              <div key={m.email} className="vrow" style={{ marginBottom: 0 }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                  <Avatar url={m.avatarUrl} name={m.name || m.email} size={28} />
                  <span style={{ minWidth: 0 }}><strong>{m.name || m.email}</strong>{m.name && <span className="badge"> {m.email}</span>}
                    {m.status === "invited" && <span className="status-pill invited" style={{ marginLeft: 8 }}>Invited</span>}{m.status === "disabled" && <span className="status-pill" style={{ marginLeft: 8 }}>Off</span>}</span>
                </span>
                {m.status === "invited" && <button className="linkbtn" disabled={busy} onClick={() => run(async () => { const r = await call(`/api/clients/${client.id}/members/invite`, "POST", { email: m.email }); if (r.ok) setNote(`Invitation sent to ${m.email}.`); })}>Send invite</button>}
                <button className="icon-btn" aria-label={`Remove ${m.email}`} disabled={busy} onClick={() => run(async () => { await call(`/api/clients/${client.id}/members`, "DELETE", { email: m.email }); router.refresh(); })}><Icon name="x" size={16} /></button>
              </div>
            ))}
          </div>
          <form className="linkbox" style={{ maxWidth: 620 }} onSubmit={(e) => { e.preventDefault(); if (parse(emails).length) add(); }}>
            <input value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="Email addresses, separated by commas" aria-label="Email addresses" />
            <button className="primary" disabled={busy || !parse(emails).length}>Add &amp; invite</button>
          </form>
          {note && <span className="badge" style={{ display: "block", marginTop: 6 }}>{note}</span>}
          {err && <span className="err" role="alert" style={{ display: "block", marginTop: 6 }}>{err}</span>}
        </section>
      )}

      {mode === "overview" && <section className="csec">
        <div className="csec-head"><h2 className="csec-name">Projects</h2><span className="badge">{projects.length}</span></div>
        {projects.length === 0 ? <p className="badge" style={{ margin: 0 }}>No projects yet. <button className="linkbtn" onClick={() => setDialog("project")}>Create the first one</button></p> : (
          <div className="pgrid">
            {projects.map((p) => <ProjectCard key={p.id} p={p} label={client.name} items={[
              { label: "Open files", icon: "arrow", onSelect: () => router.push(`/project/${p.id}`) },
              { label: "Dashboard", icon: "grid", onSelect: () => router.push(`/projects/${p.id}`) },
              { label: "Edit details", icon: "edit", onSelect: () => setDialog({ edit: p }) },
              { divider: true },
              { label: p.archived ? "Unarchive" : "Archive", icon: p.archived ? "restore" : "archive", onSelect: async () => { await call(`/api/projects/${p.id}`, "PATCH", { archived: !p.archived }); router.refresh(); } },
            ]} />)}
          </div>
        )}
      </section>}

      {mode === "overview" && !client.internal && (bookings.length > 0 || services.some((s) => s.key === "booking" && s.on)) && (
        <section className="csec">
          <div className="csec-head"><h2 className="csec-name">Studio bookings</h2><span className="badge">{bookings.length}</span><span className="spacer" /><Link href="/studio" className="linkbtn">All studio bookings</Link></div>
          {bookings.length === 0 ? <p className="badge" style={{ margin: 0 }}>No studio bookings yet.</p> : (
            <table className="ptable" style={{ maxWidth: 860 }}>
              <thead><tr><th>When</th><th>Studio</th><th>Booked by</th><th>Status</th><th>Total</th><th>Paid</th></tr></thead>
              <tbody>
                {bookings.map((b) => (
                  <tr key={b.id}>
                    <td>{new Date(Number(b.startAt.slice(0, 4)), Number(b.startAt.slice(5, 7)) - 1, Number(b.startAt.slice(8, 10))).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}, {Number(b.startAt.slice(11, 13)) % 12 || 12}:{b.startAt.slice(14, 16)} {Number(b.startAt.slice(11, 13)) < 12 ? "AM" : "PM"}</td>
                    <td>{b.roomName}</td>
                    <td className="muted">{b.clientName}{b.showTitle ? `, ${b.showTitle}` : ""}</td>
                    <td><span className={`status-pill ${b.status === "confirmed" ? "s-approved" : "s-on_hold"}`}>{b.status === "confirmed" ? "Confirmed" : "Cancelled"}</span>{b.paymentFlag && <span className="status-pill s-in_review" style={{ marginLeft: 6 }}>Unpaid</span>}</td>
                    <td>${(b.amountDueCents / 100).toLocaleString("en-US", { minimumFractionDigits: 0 })}</td>
                    <td>{b.type === "walkin" ? "paid outside" : `$${((b.paidCents ?? 0) / 100).toLocaleString("en-US", { minimumFractionDigits: 0 })}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {mode === "settings" && !client.internal && (
        <div style={{ marginTop: 28, display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button onClick={() => run(async () => { await call(`/api/clients/${client.id}`, "PATCH", { archived: !client.archived }); router.refresh(); })}>{client.archived ? "Unarchive client" : "Archive client"}</button>
          <button className="danger" onClick={() => { setErr(""); setDialog("delete"); }}>Delete client…</button>
        </div>
      )}

      {dialog === "project" && <ProjectDetailsDialog defaultClientId={client.id} clients={others} onClose={() => setDialog(null)} />}
      {dialog && typeof dialog === "object" && <ProjectDetailsDialog project={{ id: dialog.edit.id, name: dialog.edit.name, clientId: dialog.edit.clientId, description: dialog.edit.description }} clients={others} onClose={() => setDialog(null)} />}
      {dialog === "delete" && (
        <Modal title={`Delete ${client.name}?`} onClose={() => setDialog(null)}>
          <div className="modal-body"><p style={{ margin: 0 }}>{client.projects ? `This client still has ${client.projects} ${client.projects === 1 ? "project" : "projects"}. Move or delete them first.` : `${client.name} and its ${client.people} ${client.people === 1 ? "person's" : "people's"} access will be removed. Their accounts stay.`}</p>{err && <span className="err" role="alert">{err}</span>}</div>
          <div className="modal-foot"><button onClick={() => setDialog(null)}>Cancel</button><button className="primary" disabled={busy || client.projects > 0} onClick={() => run(async () => { await call(`/api/clients/${client.id}`, "DELETE"); router.push("/"); })}>Delete</button></div>
        </Modal>
      )}
    </>
  );
}
