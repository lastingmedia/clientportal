"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Modal from "./modal";

export type ClientInfo = { id: string; name: string; notes: string | null; clientType?: string; logoUrl?: string | null };

// A new client, or a client's name and notes.
export default function ClientDialog({ client, onClose, onCreated }: { client?: ClientInfo; onClose: () => void; onCreated?: (id: string) => void }) {
  const router = useRouter();
  const [name, setName] = useState(client?.name ?? "");
  const [notes, setNotes] = useState(client?.notes ?? "");
  const [clientType, setClientType] = useState(client?.clientType ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const preview = file ? URL.createObjectURL(file) : removeLogo ? null : client?.logoUrl ?? null;
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    const r = await fetch(client ? `/api/clients/${client.id}` : "/api/clients", { method: client ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, notes, clientType }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { setErr(d.error ?? "Something went wrong"); setBusy(false); return; }
    const id = client?.id ?? d.id;
    if (file) {
      const f = new FormData(); f.append("file", file);
      const u = await fetch(`/api/clients/${id}/logo`, { method: "POST", body: f });
      if (!u.ok) { const e = await u.json().catch(() => ({})); setErr(`${client ? "Saved, but the" : "Client created, but the"} logo wasn't uploaded: ${e.error ?? "try again"}`); setBusy(false); if (!client) router.refresh(); return; }
    } else if (removeLogo && client?.logoUrl) await fetch(`/api/clients/${id}/logo`, { method: "DELETE" });
    onClose();
    if (!client && onCreated) onCreated(d.id); else if (!client) router.push(`/client/${d.id}/settings#people`); else router.refresh();
  }
  return (
    <Modal title={client ? "Edit client" : "New client"} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="modal-body">
          <div className="field"><span>Logo <span className="badge">(shown as the client&apos;s cover)</span></span>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <span className="logo-prev">{/* eslint-disable-next-line @next/next/no-img-element */}{preview ? <img src={preview} alt="" /> : <span className="badge">None</span>}</span>
              <label className="btn-like"><input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" hidden onChange={(e) => { setFile(e.target.files?.[0] ?? null); setRemoveLogo(false); }} />{preview ? "Replace" : "Upload logo"}</label>
              {preview && <button type="button" className="linkbtn" onClick={() => { setFile(null); setRemoveLogo(true); }}>Remove</button>}
            </div></div>
          <label className="field"><span>Client name</span><input autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="e.g. Acme Co." /></label>
          <label className="field"><span>Client type <span className="badge">(optional, e.g. Retainer)</span></span><input list="client-types" value={clientType} maxLength={40} onChange={(e) => setClientType(e.target.value)} placeholder="e.g. Retainer" /><datalist id="client-types"><option value="Retainer" /><option value="Project" /><option value="Studio" /></datalist></label>
          <label className="field"><span>Notes <span className="badge">(optional, only the team sees these)</span></span><textarea rows={3} value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} placeholder="Billing contact, preferences…" /></label>
          {!client && <span className="badge">Next you&apos;ll add the people at this client. They&apos;ll see all of its projects.</span>}
          {err && <span className="err" role="alert">{err}</span>}
        </div>
        <div className="modal-foot"><button type="button" onClick={onClose}>Cancel</button><button className="primary" disabled={!name.trim() || busy}>{client ? "Save" : "Create client"}</button></div>
      </form>
    </Modal>
  );
}
