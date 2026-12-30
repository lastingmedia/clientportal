"use client";
import { useState } from "react";

type Client = { id: string; name: string; people: number };
type Review = { recipients: number; needsSetup: number; clients: string[] };

async function call(body: object) {
  const r = await fetch("/api/announcements", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error ?? "Something went wrong");
  return d;
}

// Write, review who gets it, then send. Nothing is emailed until the review has been shown and Send is pressed.
export default function AnnounceForm({ clients }: { clients: Client[] }) {
  const [audience, setAudience] = useState<"all" | "some">("some");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [setupLinks, setSetupLinks] = useState(true);
  const [review, setReview] = useState<Review | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");

  const audiencePayload = () => (audience === "all" ? { audience: "all" } : { audience: "some", clientIds: [...picked] });
  const changed = () => { setReview(null); setDone(""); setErr(""); };

  async function doReview(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(""); setDone("");
    try { setReview(await call({ ...audiencePayload(), subject, body, setupLinks, dryRun: true })); }
    catch (x) { setReview(null); setErr((x as Error).message); }
    setBusy(false);
  }
  async function send() {
    if (!review) return;
    setBusy(true); setErr("");
    try {
      const d = await call({ ...audiencePayload(), subject, body, setupLinks });
      setDone(`Sent to ${d.sent} ${d.sent === 1 ? "person" : "people"}${d.failed ? `. ${d.failed} could not be emailed.` : "."}`);
      setSubject(""); setBody(""); setReview(null);
    } catch (x) { setErr((x as Error).message); }
    setBusy(false);
  }

  const canReview = subject.trim() && body.trim() && (audience === "all" || picked.size > 0);

  return (
    <form onSubmit={doReview} className="authform" style={{ gap: 14 }}>
      <fieldset style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 8 }}>
        <legend style={{ marginBottom: 6 }}>Who gets it</legend>
        <label><input type="radio" name="aud" checked={audience === "all"} onChange={() => { setAudience("all"); changed(); }} /> All clients</label>
        <label><input type="radio" name="aud" checked={audience === "some"} onChange={() => { setAudience("some"); changed(); }} /> Only these clients</label>
        {audience === "some" && (
          <div style={{ display: "grid", gap: 4, maxHeight: 260, overflow: "auto", paddingLeft: 22 }}>
            {clients.map((c) => (
              <label key={c.id}>
                <input type="checkbox" checked={picked.has(c.id)} onChange={(e) => { const n = new Set(picked); e.target.checked ? n.add(c.id) : n.delete(c.id); setPicked(n); changed(); }} /> {c.name} <span className="badge">{c.people} {c.people === 1 ? "contact" : "contacts"}</span>
              </label>
            ))}
            {clients.length === 0 && <span className="badge">No clients yet.</span>}
          </div>
        )}
      </fieldset>
      <label className="field"><span>Subject</span>
        <input value={subject} maxLength={150} onChange={(e) => { setSubject(e.target.value); changed(); }} />
      </label>
      <label className="field"><span>Message</span>
        <textarea rows={8} maxLength={5000} value={body} onChange={(e) => { setBody(e.target.value); changed(); }} />
      </label>
      <label><input type="checkbox" checked={setupLinks} onChange={(e) => { setSetupLinks(e.target.checked); changed(); }} /> Include a set-password link for people who haven&apos;t set up their account yet</label>
      {err && <span className="err" role="alert">{err}</span>}
      {done && <span className="badge" role="status">{done}</span>}
      {review && (
        <div className="badge" style={{ display: "grid", gap: 6 }}>
          <span>This will email <strong>{review.recipients}</strong> {review.recipients === 1 ? "person" : "people"}{review.needsSetup ? `, ${review.needsSetup} of whom get a set-up link` : ""}.</span>
          <span>Clients: {review.clients.join(", ")}</span>
        </div>
      )}
      {!review ? (
        <button className="primary" style={{ width: "100%" }} disabled={busy || !canReview}>{busy ? "Checking…" : "Review recipients"}</button>
      ) : (
        <button type="button" className="primary" style={{ width: "100%" }} disabled={busy || review.recipients === 0} onClick={send}>{busy ? "Sending…" : `Send to ${review.recipients} ${review.recipients === 1 ? "person" : "people"}`}</button>
      )}
    </form>
  );
}
