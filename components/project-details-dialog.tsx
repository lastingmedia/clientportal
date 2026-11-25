"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Modal from "./modal";

export type Details = { id: string; name: string; clientId: string | null; description: string | null };
export type ClientOption = { id: string; name: string; internal: boolean; people: number };

// New project, or edit an existing one's name, client and description.
export default function ProjectDetailsDialog({ project, clients, defaultClientId, onClose }: { project?: Details; clients: ClientOption[]; defaultClientId?: string; onClose: () => void }) {
  const router = useRouter();
  const first = clients.find((c) => !c.internal) ?? clients[0];
  const [name, setName] = useState(project?.name ?? "");
  const [clientId, setClientId] = useState(project?.clientId ?? defaultClientId ?? first?.id ?? "");
  const [newClient, setNewClient] = useState("");
  const [description, setDescription] = useState(project?.description ?? "");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const chosen = clients.find((c) => c.id === clientId);
  const moving = !!project && clientId !== project.clientId;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    const body: Record<string, unknown> = { name, description };
    if (clientId === "__new") body.client = newClient; else body.clientId = clientId;
    const r = await fetch(project ? `/api/projects/${project.id}` : "/api/projects", { method: project ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { setErr(d.error ?? "Something went wrong"); setBusy(false); return; }
    if (project) { onClose(); router.refresh(); } else router.push(`/project/${d.id}`);
  }

  return (
    <Modal title={project ? "Edit project details" : "New project"} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="modal-body">
          <label className="field"><span>Project name</span><input autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="e.g. Spring campaign" /></label>
          <label className="field"><span>Client</span>
            <select value={clientId} onChange={(e) => setClientId(e.target.value)}>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.name}{c.internal ? " (team only)" : ""}</option>)}
              <option value="__new">+ New client…</option>
            </select></label>
          {clientId === "__new" && <label className="field"><span>New client&apos;s name</span><input value={newClient} maxLength={120} onChange={(e) => setNewClient(e.target.value)} placeholder="e.g. Acme Co." /></label>}
          {chosen && (
            <span className="badge" style={{ color: chosen.internal || !chosen.people ? undefined : "var(--warn)" }}>
              {chosen.internal ? "Only your team can see projects under this client." : chosen.people ? `${moving || !project ? "Everyone at" : "Everyone at"} ${chosen.name} (${chosen.people} ${chosen.people === 1 ? "person" : "people"}) can see this project${moving ? " as soon as you save" : ""}.` : `${chosen.name} has no people yet. Add them on the client's page.`}
            </span>
          )}
          <label className="field"><span>Description <span className="badge">(optional)</span></span><textarea rows={3} value={description} maxLength={2000} onChange={(e) => setDescription(e.target.value)} placeholder="Notes about this project" /></label>
          {err && <span className="err" role="alert">{err}</span>}
        </div>
        <div className="modal-foot"><button type="button" onClick={onClose}>Cancel</button><button className="primary" disabled={!name.trim() || (clientId === "__new" && !newClient.trim()) || busy}>{project ? "Save" : "Create project"}</button></div>
      </form>
    </Modal>
  );
}
