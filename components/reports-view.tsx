"use client";
import Link from "next/link";
import { useState } from "react";
import type { Figures, Option, Provider } from "@/lib/reports/google";

export type ReportsProps = {
  clients: { id: string; name: string }[]; selected: string; configured: boolean; connected: boolean;
  targets: Record<Provider, Option | null>; options: { ga4: Option[]; youtube: Option[]; error: string | null } | null;
  figures: Figures | null; notice: string | null; message: string | null;
};

const GA_LABELS: Record<string, string> = { users: "Users", sessions: "Sessions", views: "Page views", engaged: "Engaged sessions" };
const YT_LABELS: Record<string, string> = { views: "Views", estimatedMinutesWatched: "Minutes watched", subscribersGained: "Subscribers gained", likes: "Likes" };

// The change from the previous 28 days, as a readable percentage.
function change(now: number, before: number) {
  if (!before) return now ? "new" : "";
  const p = Math.round(((now - before) / before) * 100);
  return `${p > 0 ? "+" : ""}${p}%`;
}

function Table({ title, name, current, previous, labels }: { title: string; name: string; current: Record<string, number>; previous: Record<string, number>; labels: Record<string, string> }) {
  return (
    <section className="csec home-panel">
      <div className="csec-head"><h2 className="csec-name">{title}</h2><span className="badge">{name}</span></div>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
        <thead><tr style={{ color: "var(--dim)", textAlign: "left" }}><th style={{ padding: "6px 0", fontWeight: 500 }}>Last 28 days</th><th style={{ textAlign: "right", fontWeight: 500 }}>Now</th><th style={{ textAlign: "right", fontWeight: 500 }}>Before</th><th style={{ textAlign: "right", fontWeight: 500 }}>Change</th></tr></thead>
        <tbody>
          {Object.keys(labels).map((k) => (
            <tr key={k} style={{ borderTop: "1px solid var(--line)" }}>
              <td style={{ padding: "8px 0" }}>{labels[k]}</td>
              <td style={{ textAlign: "right", fontWeight: 600 }}>{(current[k] ?? 0).toLocaleString()}</td>
              <td style={{ textAlign: "right", color: "var(--dim)" }}>{(previous[k] ?? 0).toLocaleString()}</td>
              <td style={{ textAlign: "right" }}>{change(current[k] ?? 0, previous[k] ?? 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

// The Reports page: connect the client's Google account, choose the property and channel, and read the last 28 days.
export default function ReportsView(p: ReportsProps) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pick, setPick] = useState<{ ga4: string; youtube: string }>({ ga4: "", youtube: "" });

  async function connect() {
    setBusy(true); setErr(null);
    const r = await fetch("/api/reports/google/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId: p.selected }) });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.url) { window.location.assign(d.url); return; }
    setBusy(false); setErr(d.error ?? "Couldn't start the Google sign-in. Please try again.");
  }
  async function save() {
    setBusy(true); setErr(null);
    for (const provider of ["ga4", "youtube"] as Provider[]) {
      const id = pick[provider];
      if (!id) continue;
      const r = await fetch("/api/reports/target", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId: p.selected, provider, id }) });
      if (!r.ok) { const d = await r.json().catch(() => ({})); setBusy(false); setErr(d.error ?? "Couldn't save that choice."); return; }
    }
    window.location.reload();
  }
  async function disconnect() {
    if (!window.confirm("Disconnect this client's Google account? Their figures will stop showing, and the saved choices are removed.")) return;
    setBusy(true);
    await fetch("/api/reports/disconnect", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId: p.selected }) });
    window.location.assign(`/reports?client=${encodeURIComponent(p.selected)}`);
  }

  const needPick = p.connected && p.options && (!p.targets.ga4 || !p.targets.youtube);
  const hasFigures = !!p.figures && (!!p.figures.ga4 || !!p.figures.youtube);
  const reconnect = !p.connected || !!p.figures?.reconnect;
  const notice = p.notice === "connected" ? "Connected. Choose which property and channel to show." : p.notice === "denied" ? "The Google sign-in was cancelled, so nothing was connected." : p.notice === "forbidden" ? "You don't have access to that client's reports." : p.notice === "error" ? (p.message ?? "The Google sign-in didn't finish. Please try again.") : null;

  return (
    <div className="content"><div className="page">
      <h1 style={{ marginBottom: 14 }}>Reports</h1>
      {p.clients.length > 1 && (
        <nav aria-label="Clients" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 20 }}>
          {p.clients.map((c) => (
            <Link key={c.id} href={`/reports?client=${c.id}`} className={c.id === p.selected ? "btn-like primary" : "btn-like"} aria-current={c.id === p.selected ? "true" : undefined}>{c.name}</Link>
          ))}
        </nav>
      )}
      {notice && <p className="badge" role="status" style={{ marginBottom: 16 }}>{notice}</p>}
      {err && <p className="err" role="alert" style={{ marginBottom: 16 }}>{err}</p>}
      {!p.configured && <p className="badge" style={{ marginBottom: 16 }}>Google sign-in isn&apos;t set up on the server yet, so reports can&apos;t connect.</p>}

      {!p.connected || reconnect ? (
        <section className="csec home-panel">
          <div className="csec-head"><h2 className="csec-name">{p.connected ? "Google needs to be connected again" : "Connect Google"}</h2></div>
          <p className="badge" style={{ margin: "0 0 14px" }}>Sign in with the Google account that has access to this client&apos;s Google Analytics 4 property and YouTube channel. We only ask to read figures, never to change anything.</p>
          <button className="primary" disabled={busy || !p.configured} onClick={connect}>{busy ? "Opening Google…" : "Connect Google account"}</button>
        </section>
      ) : null}

      {p.connected && needPick && p.options && (
        <section className="csec home-panel">
          <div className="csec-head"><h2 className="csec-name">Choose what to show</h2></div>
          {p.options.error && <p className="err" style={{ marginBottom: 12 }}>{p.options.error}</p>}
          <div style={{ display: "grid", gap: 12, maxWidth: 560 }}>
            {!p.targets.ga4 && (
              <label className="field"><span>Google Analytics 4 property</span>
                <select value={pick.ga4} onChange={(e) => setPick({ ...pick, ga4: e.target.value })}>
                  <option value="">{p.options.ga4.length ? "Choose a property" : "No properties found on this account"}</option>
                  {p.options.ga4.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </label>
            )}
            {!p.targets.youtube && (
              <label className="field"><span>YouTube channel</span>
                <select value={pick.youtube} onChange={(e) => setPick({ ...pick, youtube: e.target.value })}>
                  <option value="">{p.options.youtube.length ? "Choose a channel" : "No channels found on this account"}</option>
                  {p.options.youtube.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </label>
            )}
            <div><button className="primary" disabled={busy || (!pick.ga4 && !pick.youtube)} onClick={save}>{busy ? "Saving…" : "Save choices"}</button></div>
          </div>
        </section>
      )}

      {p.figures?.errors.map((e, i) => <p key={i} className="err" role="alert" style={{ marginBottom: 12 }}>{e}</p>)}

      {hasFigures && p.figures && (
        <>
          {p.figures.ga4 && <Table title="Google Analytics" name={p.figures.ga4.name} current={p.figures.ga4.current} previous={p.figures.ga4.previous} labels={GA_LABELS} />}
          {p.figures.youtube && <Table title="YouTube" name={p.figures.youtube.name} current={p.figures.youtube.current} previous={p.figures.youtube.previous} labels={YT_LABELS} />}
          <p className="badge" style={{ margin: "0 0 12px" }}>Updated {new Date(p.figures.fetchedAt).toLocaleString()}. Figures refresh about every six hours.</p>
          <button className="linkbtn" disabled={busy} onClick={disconnect}>Disconnect Google account</button>
        </>
      )}

      {p.connected && !needPick && !hasFigures && !p.figures?.errors.length && (
        <p className="badge">Figures will show up here shortly.</p>
      )}
    </div></div>
  );
}
