"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CLIENT_TYPES, SERVICE_LIST } from "./client-details-form";

// Add a client: the details, the services we provide, and the first contact, who is invited to set up their account.
export default function NewClientForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [clientType, setClientType] = useState("");
  const [showcase, setShowcase] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [slackWebhook, setSlackWebhook] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const field = (label: string, input: React.ReactNode, hint?: string) => (
    <label className="field"><span>{label} {hint && <span className="badge">{hint}</span>}</span>{input}</label>
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr("");
    const r = await fetch("/api/clients", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), clientType, showcase, notes, contactName: contactName.trim(), contactEmail: contactEmail.trim() }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { setErr(d.error ?? "Couldn't add the client"); setBusy(false); return; }
    const id = d.id as string;
    // the logo and Slack routing are optional extras, saved once the client exists
    if (file) {
      const f = new FormData();
      f.append("file", file);
      await fetch(`/api/clients/${id}/logo`, { method: "POST", body: f });
    }
    if (slackWebhook.trim()) {
      await fetch(`/api/clients/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slackWebhook: slackWebhook.trim() }) });
    }
    router.push(`/settings/people?client=${id}`);
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="csec home-panel" style={{ maxWidth: 720 }}>
      <div className="csec-head"><h2 className="csec-name">Client details</h2></div>
      <div style={{ display: "grid", gap: 14 }}>
        {field("Client name", <input required autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="e.g. Acme Co." />)}
        {field("Client type", (
          <select value={clientType} onChange={(e) => setClientType(e.target.value)}>
            <option value="">Not set</option>
            {CLIENT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        ), "(a Retainer client's studio time is not charged)")}
        <fieldset style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 8 }}>
          <legend style={{ marginBottom: 6 }}>Services we provide <span className="badge">(shown on the client&apos;s profile)</span></legend>
          {SERVICE_LIST.map((x) => (
            <label key={x} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}>
              <input type="checkbox" checked={showcase.includes(x)} onChange={(e) => setShowcase((v) => (e.target.checked ? [...v, x] : v.filter((y) => y !== x)))} />
              {x}
            </label>
          ))}
        </fieldset>
        {field("Logo", <input type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />, "(optional, shown as the client's cover)")}
        {field("Notes", <textarea rows={3} value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} placeholder="Billing contact, preferences…" />, "(optional, only the team sees these)")}
        {field("Slack channel webhook", <input type="url" value={slackWebhook} onChange={(e) => setSlackWebhook(e.target.value)} placeholder="https://hooks.slack.com/services/…" />, "(optional)")}

        <fieldset style={{ border: 0, padding: 0, margin: "8px 0 0", display: "grid", gap: 10 }}>
          <legend style={{ marginBottom: 6 }}>First contact <span className="badge">(they&apos;ll get an email to set up their account)</span></legend>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
            {field("Name", <input required value={contactName} maxLength={80} onChange={(e) => setContactName(e.target.value)} />)}
            {field("Email", <input required type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} />)}
          </div>
        </fieldset>

        {err && <span className="err" role="alert">{err}</span>}
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <button className="primary" disabled={busy || !name.trim() || !contactName.trim() || !contactEmail.trim()}>{busy ? "Adding…" : "Add client"}</button>
          <Link href="/settings/people" className="btn-like">Cancel</Link>
        </div>
      </div>
    </form>
  );
}
