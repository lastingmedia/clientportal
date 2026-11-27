"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ImportReport } from "@/lib/studio/legacy";

const usd = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
const PHRASE = "ERASE STUDIO DATA";

async function post(url: string, body: object): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { ok: r.ok, data: await r.json().catch(() => ({})) };
}

// Bring the old WordPress plugin's studio data in, check it first, then (only when ready) turn the studio on.
export default function StudioImportView({ paused, importedAt, timezone }: { paused: boolean; importedAt: number | null; timezone: string }) {
  const router = useRouter();
  const [file, setFile] = useState<unknown>(null), [name, setName] = useState("");
  const [report, setReport] = useState<ImportReport | null>(null);
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false), [done, setDone] = useState(false);
  const [reset, setReset] = useState("");

  async function choose(f: File | undefined) {
    setReport(null); setErr(""); setDone(false); setFile(null); setName("");
    if (!f) return;
    try { setFile(JSON.parse(await f.text())); setName(f.name); } catch { setErr("That file is not valid JSON. Use the file downloaded by the exporter plugin."); }
  }
  async function run(dryRun: boolean) {
    setBusy(true); setErr("");
    const r = await post("/api/studio/import", { data: file, dryRun, confirmReset: reset });
    setBusy(false);
    if (typeof r.data.error === "string") { setErr(r.data.error); return; }
    const rep = r.data as unknown as ImportReport;
    setReport(rep);
    if (!dryRun && rep.ok) { setDone(true); router.refresh(); }
  }
  async function live() {
    if (!confirm("Go live? Charges, reminders, calendar sync and customer booking start immediately. Only do this after the old plugin is switched off.")) return;
    setBusy(true); setErr("");
    const r = await post("/api/studio/live", {});
    setBusy(false);
    if (typeof r.data.error === "string") setErr(r.data.error); else router.refresh();
  }

  return (
    <>
      <div className="client-head"><div><h1>Import from the old plugin</h1><p className="badge" style={{ margin: "4px 0 0" }}>Studio time zone: {timezone.replace("_", " ")}. It must match the old site.</p></div></div>

      {paused && (
        <section className="csec" style={{ maxWidth: 860 }}>
          <div className="csec-head"><h2 className="csec-name">Paused{importedAt ? ` since ${new Date(importedAt).toLocaleString()}` : ""}</h2></div>
          <p>Nothing is being charged, reminded or synced, and customers cannot book or change bookings here. The old plugin is still running the studio. When it is switched off and Stripe points here, go live.</p>
          <button className="primary" disabled={busy} onClick={live}>Go live</button>
        </section>
      )}

      <section className="csec" style={{ maxWidth: 860 }}>
        <div className="csec-head"><h2 className="csec-name">1. Choose the export file</h2></div>
        <p className="badge">From the old site: install tools/wordpress-export/lmb-export.php, then Tools &gt; Export Studio Data. The file holds customer details, so keep it private.</p>
        <input type="file" accept="application/json,.json" onChange={(e) => choose(e.target.files?.[0])} />
        <div style={{ marginTop: 12, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button disabled={busy || !file} onClick={() => run(true)}>Check the file (writes nothing)</button>
          {name && <span className="badge">{name}</span>}
        </div>
      </section>

      {err && <p className="err" role="alert" style={{ maxWidth: 860 }}>{err}</p>}

      {report && (
        <section className="csec" style={{ maxWidth: 860 }}>
          <div className="csec-head"><h2 className="csec-name">{done ? "Imported. The studio is paused." : report.ok ? "The file checks out" : "Not ready: fix these first"}</h2></div>
          {report.errors.length > 0 && <ul className="err">{report.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>}
          {report.warnings.length > 0 && <><p className="badge">Worth a look:</p><ul>{report.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></>}
          {Object.keys(report.counts).length > 0 && (
            <table className="tbl" style={{ margin: "10px 0" }}><tbody>
              {Object.entries(report.counts).map(([k, v]) => <tr key={k}><td>{k.replace(/([A-Z])/g, " $1").toLowerCase()}</td><td>{v}</td></tr>)}
              <tr><td>upcoming confirmed sessions</td><td>{report.upcoming}</td></tr>
              <tr><td>checkouts still holding a slot</td><td>{report.liveHolds}</td></tr>
              <tr><td>payments received (net of refunds)</td><td>{usd(report.money.chargedCents - report.money.refundedCents)}</td></tr>
              <tr><td>unpaid or in-flight charges</td><td>{report.unpaidCharges} ({usd(report.money.unpaidCents)})</td></tr>
            </tbody></table>
          )}
          {report.handBuilt.length > 0 && <><p className="badge">Not carried over (the new app emails admins directly; set the sender with SMTP settings):</p><ul>{report.handBuilt.map((h) => <li key={h.key}><code>{h.key}</code>: {h.value}</li>)}</ul></>}
          {report.ok && !done && (
            <>
              <p className="badge">The import is all or nothing and leaves the studio paused. If this app already has studio data, type {PHRASE} to replace it (take a backup first).</p>
              <label className="field" style={{ maxWidth: 320 }}><span>Only if replacing test data</span><input value={reset} onChange={(e) => setReset(e.target.value)} placeholder={PHRASE} /></label>
              <button className="primary" disabled={busy} onClick={() => run(false)}>Import now</button>
            </>
          )}
        </section>
      )}
    </>
  );
}
