"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { timeAgo } from "@/lib/format";
import Avatar from "./avatar";
import { Icon } from "./icons";
import Menu from "./menu";
import Modal from "./modal";
import type { Person } from "@/lib/users";

async function call(url: string, method: string, body?: object) {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error ?? "Something went wrong");
  return d;
}

type Dialog = { kind: "add"; role: "team" | "client" } | { kind: "link"; person: string; link: string | null } | { kind: "remove"; p: Person } | { kind: "edit"; p: Person };

export default function PeopleView({ people, me, admin, clients: clientList }: { people: Person[]; me: string; admin: boolean; clients: { id: string; name: string }[] }) {
  const router = useRouter();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [editRole, setEditRole] = useState<"admin" | "team" | "client">("team");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [clientId, setClientId] = useState("");
  const [newClient, setNewClient] = useState("");
  const team = people.filter((p) => p.role !== "client");
  const contacts = people.filter((p) => p.role === "client");
  const close = () => { setDialog(null); setErr(""); setBusy(false); setCopied(false); };
  const act = async (fn: () => Promise<void>) => { setBusy(true); setErr(""); try { await fn(); } catch (e) { setErr((e as Error).message); } setBusy(false); };
  const roleLabel = (p: Person) => (p.role === "admin" ? "Admin" : p.role === "team" ? "Team member" : "Client");

  const menuFor = (p: Person) => {
    if (p.env && p.id.startsWith("env:")) return [{ label: "Set up by the server (OWNER_EMAILS)", onSelect: () => {}, disabled: true }];
    const canManage = p.role === "client" || admin;
    if (!canManage) return [{ label: "Only an admin can change this person", onSelect: () => {}, disabled: true }];
    return [
      { label: "Edit details", icon: "edit" as const, onSelect: () => { setName(p.name ?? ""); setEmail(p.email); setEditRole(p.role); setErr(""); setDialog({ kind: "edit", p }); } },
      ...(p.twoFactor ? [{ label: "Reset two-factor sign-in", icon: "restore" as const, onSelect: () => act(async () => { await call(`/api/people/${p.id}/2fa`, "DELETE"); router.refresh(); }) }] : []),
      ...(p.status !== "disabled" ? [{ label: p.status === "invited" ? "Send invitation again" : "Send password reset", icon: "send" as const, onSelect: () => act(async () => { const d = await call(`/api/people/${p.id}/link`, "POST", {}); setDialog({ kind: "link", person: p.email, link: d.link }); }) }] : []),
      ...(!p.env && p.email !== me ? [
        { label: p.status === "disabled" ? "Turn access back on" : "Turn off access", icon: p.status === "disabled" ? ("restore" as const) : ("archive" as const), onSelect: () => act(async () => { await call(`/api/people/${p.id}`, "PATCH", { active: p.status === "disabled" }); router.refresh(); }) },
        { divider: true as const },
        { label: "Remove", icon: "trash" as const, onSelect: () => { setErr(""); setDialog({ kind: "remove", p }); } },
      ] : []),
    ];
  };

  const table = (rows: Person[], clientsTable: boolean) => (
    <table className="ptable">
      <thead><tr><th>Name</th><th>Email</th><th>Role</th>{clientsTable && <th>Client</th>}<th>Status</th><th>Last sign-in</th><th /></tr></thead>
      <tbody>
        {rows.map((p) => (
          <tr key={p.id}>
            <td style={{ fontWeight: 550 }}><span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}><Avatar url={p.avatarUrl} name={p.name || p.email} size={28} />{p.name || <span className="muted">—</span>}</span>{p.email === me && <span className="badge"> (you)</span>}</td>
            <td>{p.email}</td><td>{roleLabel(p)}</td>
            {clientsTable && <td>{p.clients.length ? p.clients.map((c, i) => <span key={c.id}>{i > 0 && ", "}<a href={`/client/${c.id}`}>{c.name}</a></span>) : <span className="muted">{p.assets ? `${p.assets} shared ${p.assets === 1 ? "asset" : "assets"}` : "—"}</span>}</td>}
            <td><span className={`status-pill ${p.status}`}>{p.status === "active" ? "Active" : p.status === "invited" ? "Invited" : "Off"}</span>{p.twoFactor && <span className="badge" title="Two-factor sign-in is on" style={{ marginLeft: 6 }}>2FA</span>}</td>
            <td className="muted">{p.lastLogin ? timeAgo(p.lastLogin) : "Never"}</td>
            <td style={{ textAlign: "right" }}><Menu align="right" label={`Actions for ${p.email}`} trigger={<span className="icon-btn" style={{ pointerEvents: "none" }}><Icon name="dots" size={18} /></span>} items={menuFor(p)} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <>
      <section className="people-sec">
        <div className="sec-head"><h2 style={{ flex: 1 }}>Team members</h2>
          {admin && <button className="primary btn-ico" onClick={() => { setName(""); setEmail(""); setErr(""); setDialog({ kind: "add", role: "team" }); }}><Icon name="plus" size={16} />Add team member</button>}</div>
        <p className="badge" style={{ marginBottom: 10 }}>Team members see and manage every project. Admins can also manage the team.</p>
        {table(team, false)}
      </section>

      <section className="people-sec">
        <div className="sec-head"><h2 style={{ flex: 1 }}>Clients</h2>
          <button className="primary btn-ico" onClick={() => { setName(""); setEmail(""); setErr(""); setClientId(clientList[0]?.id ?? "new"); setNewClient(""); setDialog({ kind: "add", role: "client" }); }}><Icon name="plus" size={16} />Add client contact</button></div>
        <p className="badge" style={{ marginBottom: 10 }}>Each person belongs to a client and sees all of that client's projects, including new ones. Manage a client's people from its page.</p>
        {contacts.length ? table(contacts, true) : <div className="empty" style={{ paddingTop: 30 }}><p>No client contacts yet. Add someone here, or open a client from the home page.</p></div>}
      </section>

      {dialog?.kind === "add" && (
        <Modal title={dialog.role === "team" ? "Add team member" : "Add client contact"} onClose={close}>
          <form onSubmit={(e) => { e.preventDefault(); act(async () => {
            if (dialog.role === "client") {
              let id = clientId;
              if (id === "new") id = (await call("/api/clients", "POST", { name: newClient })).id;
              const d = await call(`/api/clients/${id}/members`, "POST", { emails: [email], name });
              router.refresh();
              if (d.skipped?.length) throw new Error(`${email} is on your team already, who see everything.`);
              setDialog({ kind: "link", person: email, link: null });
              return;
            }
            const d = await call("/api/people", "POST", { email, name, role: dialog.role }); router.refresh(); setDialog({ kind: "link", person: email, link: d.link });
          }); }}>
            <div className="modal-body">
              <label className="field"><span>Name <span className="badge">(optional)</span></span><input autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></label>
              <label className="field"><span>Email</span><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
              {dialog.role === "client" && (
                <>
                  <label className="field"><span>Client</span>
                    <select value={clientId} onChange={(e) => setClientId(e.target.value)}>
                      {clientList.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      <option value="new">New client…</option>
                    </select></label>
                  {clientId === "new" && <label className="field"><span>New client name</span><input value={newClient} maxLength={120} onChange={(e) => setNewClient(e.target.value)} /></label>}
                </>
              )}
              <span className="badge">They'll get an email to set a password. {dialog.role === "team" ? "They'll see every project." : "They'll see every project under that client, including new ones."}</span>
              {err && <span className="err" role="alert">{err}</span>}
            </div>
            <div className="modal-foot"><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={busy || !email.trim() || (dialog.role === "client" && clientId === "new" && !newClient.trim())}>Send invitation</button></div>
          </form>
        </Modal>
      )}
      {dialog?.kind === "link" && (
        <Modal title="Invitation sent" onClose={close}>
          <div className="modal-body">
            <p>An email with a link to set a password was sent to <strong>{dialog.person}</strong>. If it doesn't arrive, you can send them this link yourself. It works once and expires in 7 days.</p>
            {dialog.link && (
              <div className="linkbox"><input readOnly value={dialog.link} onFocus={(e) => e.currentTarget.select()} aria-label="Invitation link" />
                <button onClick={async () => { try { await navigator.clipboard.writeText(dialog.link!); setCopied(true); } catch {} }}>{copied ? "Copied" : "Copy"}</button></div>
            )}
          </div>
          <div className="modal-foot"><button className="primary" onClick={close}>Done</button></div>
        </Modal>
      )}
      {dialog?.kind === "edit" && (
        <Modal title="Edit person details" onClose={close}>
          <form onSubmit={(e) => { e.preventDefault(); act(async () => { await call(`/api/people/${dialog.p.id}`, "PATCH", { name, email, role: editRole }); close(); router.refresh(); }); }}>
            <div className="modal-body">
              <label className="field"><span>Name</span><input autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></label>
              <label className="field"><span>Email</span><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
              {admin && !dialog.p.env && <label className="field"><span>Role</span><select value={editRole} onChange={(e) => setEditRole(e.target.value as "admin" | "team" | "client")}><option value="client">Client</option><option value="team">Team member</option><option value="admin">Admin</option></select></label>}
              <span className="badge">Changing an email updates their project access and signs their account in under the new address.</span>
              {err && <span className="err" role="alert">{err}</span>}
            </div>
            <div className="modal-foot"><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={busy}>Save</button></div>
          </form>
        </Modal>
      )}
      {dialog?.kind === "remove" && (
        <Modal title={`Remove ${dialog.p.name || dialog.p.email}?`} onClose={close}>
          <div className="modal-body"><p>{dialog.p.email} will be signed out and lose access immediately. {dialog.p.role === "client" ? "They are also taken off every share link. " : ""}Their comments stay.</p>{err && <span className="err" role="alert">{err}</span>}</div>
          <div className="modal-foot"><button onClick={close}>Cancel</button><button className="primary" disabled={busy} onClick={() => act(async () => { await call(`/api/people/${dialog.p.id}`, "DELETE"); close(); router.refresh(); })}>Remove</button></div>
        </Modal>
      )}
    </>
  );
}
