"use client";
import { useRouter } from "next/navigation";
import SlackChannelPanel from "./slack-channel-panel";
import { useState } from "react";

export const CLIENT_TYPES = ["Retainer", "Project", "Studio"];
export const SERVICE_LIST = ["Studio Production", "Media Post-Production", "Social Media Development", "YouTube Development", "Creator Representation", "Website Maintenance"];

export type ClientDetails = { id: string; name: string; notes: string | null; clientType?: string; logoUrl?: string | null; showcase?: string[]; slackWebhook?: string | null; shows?: string[] };

// A client's details (logo, name, type and team notes), edited on the client's settings page.
export default function ClientDetailsForm({ client }: { client: ClientDetails }) {
  const router = useRouter();
  const [name, setName] = useState(client.name);
  const [notes, setNotes] = useState(client.notes ?? "");
  const [clientType, setClientType] = useState(client.clientType ?? "");
  const [showcase, setShowcase] = useState<string[]>(client.showcase ?? []);
  const [slackWebhook, setSlackWebhook] = useState(client.slackWebhook ?? "");
  const [shows, setShows] = useState<string[]>(client.shows ?? []);
  const [showDraft, setShowDraft] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const preview = file ? URL.createObjectURL(file) : removeLogo ? null : client.logoUrl ?? null;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(""); setSaved(false);
    const r = await fetch(`/api/clients/${client.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, notes, clientType, showcase, slackWebhook, shows }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) { setErr(d.error ?? "Couldn't save"); setBusy(false); return; }
    if (file) {
      const f = new FormData();
      f.append("file", file);
      const u = await fetch(`/api/clients/${client.id}/logo`, { method: "POST", body: f });
      if (!u.ok) { const x = await u.json().catch(() => ({})); setErr(`Saved, but the logo wasn't uploaded: ${x.error ?? "try again"}`); setBusy(false); router.refresh(); return; }
      setFile(null);
    } else if (removeLogo && client.logoUrl) {
      await fetch(`/api/clients/${client.id}/logo`, { method: "DELETE" });
      setRemoveLogo(false);
    }
    setBusy(false); setSaved(true); router.refresh();
  }

  return (
    <form onSubmit={save} className="csec home-panel" style={{ maxWidth: 720 }}>
      <div className="csec-head"><h2 className="csec-name">Details</h2>{saved && <span className="badge" role="status">Saved</span>}</div>
      <div style={{ display: "grid", gap: 14 }}>
        <div className="field"><span>Logo <span className="badge">(shown as the client&apos;s cover)</span></span>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span className="logo-prev">{/* eslint-disable-next-line @next/next/no-img-element */}{preview ? <img src={preview} alt="" /> : <span className="badge">None</span>}</span>
            <label className="btn-like"><input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" hidden onChange={(e) => { setFile(e.target.files?.[0] ?? null); setRemoveLogo(false); }} />{preview ? "Replace" : "Upload logo"}</label>
            {preview && <button type="button" className="linkbtn" onClick={() => { setFile(null); setRemoveLogo(true); }}>Remove</button>}
          </div>
        </div>
        <label className="field"><span>Client name</span><input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="e.g. Acme Co." /></label>
        <label className="field"><span>Client type <span className="badge">(optional)</span></span>
          <select value={clientType} onChange={(e) => setClientType(e.target.value)}>
            <option value="">Not set</option>
            {[...CLIENT_TYPES, ...(clientType && !CLIENT_TYPES.includes(clientType) ? [clientType] : [])].map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <fieldset style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 8 }}>
          <legend style={{ marginBottom: 6 }}>Services we provide <span className="badge">(shown on the client&apos;s profile)</span></legend>
          {SERVICE_LIST.map((x) => (
            <label key={x} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}>
              <input type="checkbox" checked={showcase.includes(x)} onChange={(e) => setShowcase((v) => e.target.checked ? [...v, x] : v.filter((y) => y !== x))} />
              {x}
            </label>
          ))}
        </fieldset>
        <fieldset style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 8 }}>
          <legend style={{ marginBottom: 2 }}>Shows <span className="badge">(the shows this client records with us)</span></legend>
          {shows.length > 0 && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {shows.map((x) => (
                <span key={x} className="pill" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  {x}
                  <button type="button" aria-label={`Remove ${x}`} className="linkbtn" onClick={() => setShows((v) => v.filter((y) => y !== x))}>×</button>
                </span>
              ))}
            </div>
          )}
          <div style={{ display: "flex", gap: 8 }}>
            <input value={showDraft} maxLength={120} placeholder="Add a show" onChange={(e) => setShowDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); const t = showDraft.trim(); if (t && !shows.some((y) => y.toLowerCase() === t.toLowerCase())) setShows([...shows, t]); setShowDraft(""); } }} />
            <button type="button" onClick={() => { const t = showDraft.trim(); if (t && !shows.some((y) => y.toLowerCase() === t.toLowerCase())) setShows([...shows, t]); setShowDraft(""); }} disabled={!showDraft.trim()}>Add show</button>
          </div>
        </fieldset>
        <label className="field"><span>Notes <span className="badge">(optional, only the team sees these)</span></span><textarea rows={3} value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} placeholder="Billing contact, preferences…" /></label>
        <fieldset style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 8 }}>
          <legend style={{ marginBottom: 2 }}>Slack routing</legend>
          <span className="badge">Send this client&apos;s portal chat to a dedicated Slack channel. Leave blank to use the global Slack integration.</span>
          <SlackChannelPanel clientId={client.id} />
          <label className="field"><span>Slack channel webhook <span className="badge">(optional)</span></span><input type="url" value={slackWebhook} onChange={(e) => setSlackWebhook(e.target.value)} placeholder="https://hooks.slack.com/services/…" /></label>
        </fieldset>
        {err && <span className="err" role="alert">{err}</span>}
        <div><button className="primary" disabled={!name.trim() || busy}>{busy ? "Saving…" : "Save details"}</button></div>
      </div>
    </form>
  );
}
