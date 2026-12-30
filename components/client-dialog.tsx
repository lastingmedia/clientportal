"use client";
import { featureOn } from "@/lib/features";
import { useRouter } from "next/navigation";
import { useState } from "react";
import Modal from "./modal";

const CLIENT_TYPES = ["Retainer", "Project", "Studio"];
const SHOWCASE = ["Studio Production", "Media Post-Production", "Social Media Development", "YouTube Development", "Creator Representation", "Website Maintenance"];
// the portal modules a client can have (the same keys as lib/services.ts)
const PORTAL = ([["review", "Review"], ["projects", "Project dashboard"], ["booking", "Studio booking"], ["reports", "Reports"]] as const).filter(([k]) => featureOn(k));

// Adding a new client. The team sets the essentials; the first contact then gets an invitation to set up their portal account,
// and is walked through onboarding (their details, brand and approvals) when they sign in.
export default function ClientDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [clientType, setClientType] = useState("");
  const [showcase, setShowcase] = useState<string[]>([]);
  const [services, setServices] = useState<string[]>(["booking"]);
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const toggle = (list: string[], set: (v: string[]) => void, x: string, on: boolean) => set(on ? [...list, x] : list.filter((y) => y !== x));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    const r = await fetch("/api/clients", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, clientType, showcase, services, contactName, contactEmail, notes }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { setErr(d.error ?? "Something went wrong"); setBusy(false); return; }
    onClose();
    router.push(`/client/${d.id}/settings#people`);
  }

  return (
    <Modal title="New client" onClose={onClose}>
      <form onSubmit={submit}>
        <div className="modal-body" style={{ display: "grid", gap: 14 }}>
          <label className="field"><span>Client name</span><input autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="e.g. Acme Co." /></label>
          <label className="field"><span>Client type <span className="badge">(optional)</span></span>
            <select value={clientType} onChange={(e) => setClientType(e.target.value)}>
              <option value="">Not set</option>
              {CLIENT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <fieldset style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 6 }}>
            <legend style={{ marginBottom: 4 }}>Services we provide</legend>
            {SHOWCASE.map((x) => (
              <label key={x} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}>
                <input type="checkbox" checked={showcase.includes(x)} onChange={(e) => toggle(showcase, setShowcase, x, e.target.checked)} />{x}
              </label>
            ))}
          </fieldset>
          <fieldset style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 6 }}>
            <legend style={{ marginBottom: 4 }}>Portal sections <span className="badge">(what they can use)</span></legend>
            {PORTAL.map(([k, label]) => (
              <label key={k} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}>
                <input type="checkbox" checked={services.includes(k)} onChange={(e) => toggle(services, setServices, k, e.target.checked)} />{label}
              </label>
            ))}
          </fieldset>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <label className="field"><span>Contact name</span><input value={contactName} maxLength={80} onChange={(e) => setContactName(e.target.value)} placeholder="Their full name" /></label>
            <label className="field"><span>Contact email</span><input type="email" value={contactEmail} maxLength={200} onChange={(e) => setContactEmail(e.target.value)} placeholder="name@company.com" /></label>
          </div>
          <span className="badge">We&apos;ll email them to set up their portal account. Their first sign-in takes them through the setup steps.</span>
          <label className="field"><span>Notes <span className="badge">(optional, only the team sees these)</span></span><textarea rows={2} value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} /></label>
          {err && <span className="err" role="alert">{err}</span>}
        </div>
        <div className="modal-foot"><button type="button" onClick={onClose}>Cancel</button><button className="primary" disabled={!name.trim() || !contactName.trim() || !contactEmail.trim() || busy}>{busy ? "Creating…" : "Create client and invite contact"}</button></div>
      </form>
    </Modal>
  );
}
