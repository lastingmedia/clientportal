"use client";
import Link from "next/link";
import { useState } from "react";
import type { Figures, Option, Provider } from "@/lib/reports/google";
import type { VistaProfile } from "@/lib/reports/vista";

type VistaData = {
  mapped: number[]; isOwner: boolean; previous: Record<string, number> | null;
  latest: { weekStart: string; weekEnd: string; takenAt: number; profiles: VistaProfile[]; totals: Record<string, number> } | null;
};
// Plain-language labels; the explanation sits under each name, and in the tooltip.
const VISTA_LABELS: Record<string, string> = { followers: "Followers", reach: "Reach", impressions: "Impressions", engagement: "Engagement", views: "Video views", profile_views: "Profile visits", comments: "Comments" };
const VISTA_HELP: Record<string, string> = { followers: "People following the account at the end of the week", reach: "Different people who saw your posts", impressions: "Times your posts were shown, including repeat views", engagement: "Likes, comments and shares", views: "Times your videos were played", profile_views: "Times someone opened your profile", comments: "Comments left on your posts" };

export type ReportsProps = {
  clients: { id: string; name: string }[]; selected: string; configured: boolean; connected: boolean;
  targets: Record<Provider, Option | null>; options: { ga4: Option[]; youtube: Option[]; error: string | null } | null;
  figures: Figures | null; notice: string | null; message: string | null;
  vista: VistaData; clientId: string;
};

const GA_LABELS: Record<string, string> = { users: "Visitors", sessions: "Visits", views: "Pages viewed", engaged: "Engaged visits" };
const GA_HELP: Record<string, string> = { users: "Different people who came to the website", sessions: "Each time someone came to the website", views: "Pages people looked at", engaged: "Visits where someone stayed a while or interacted" };
const YT_LABELS: Record<string, string> = { views: "Views", estimatedMinutesWatched: "Minutes watched", subscribersGained: "New subscribers", likes: "Likes" };
const YT_HELP: Record<string, string> = { views: "Times your videos were played", estimatedMinutesWatched: "Total time people spent watching", subscribersGained: "People who subscribed in the period", likes: "Likes on your videos" };

// The change from the previous 28 days, as a readable percentage.
function change(now: number, before: number) {
  if (!before) return now ? "new" : "";
  const p = Math.round(((now - before) / before) * 100);
  return `${p > 0 ? "+" : ""}${p}%`;
}

function Table({ title, logo, name, current, previous, labels, help }: { title: string; logo: string; name: string; current: Record<string, number>; previous: Record<string, number>; labels: Record<string, string>; help: Record<string, string> }) {
  return (
    <section className="csec home-panel">
      <div className="csec-head">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logo} alt={title} style={{ height: 22, width: "auto", display: "block" }} />
        <span className="badge">{name}</span>
      </div>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
        <thead><tr style={{ color: "var(--dim)", textAlign: "left" }}><th style={{ padding: "6px 0", fontWeight: 500 }}>Last 28 days</th><th style={{ textAlign: "right", fontWeight: 500 }}>Now</th><th style={{ textAlign: "right", fontWeight: 500 }}>Before</th><th style={{ textAlign: "right", fontWeight: 500 }}>Change</th></tr></thead>
        <tbody>
          {Object.keys(labels).map((k) => (
            <tr key={k} style={{ borderTop: "1px solid var(--line)" }}>
              <td style={{ padding: "8px 0" }}>{labels[k]}<div className="badge" style={{ margin: 0, fontSize: 12 }}>{help[k]}</div></td>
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

      <VistaPanel data={p.vista} clientId={p.clientId} />

      {p.figures?.errors.map((e, i) => <p key={i} className="err" role="alert" style={{ marginBottom: 12 }}>{e}</p>)}

      {hasFigures && p.figures && (
        <>
          <div className="report-grid">
          {p.figures.ga4 && <Table title="Google Analytics" logo="/brand/google-analytics.png" name={p.figures.ga4.name} current={p.figures.ga4.current} previous={p.figures.ga4.previous} labels={GA_LABELS} help={GA_HELP} />}
          {p.figures.youtube && <Table title="YouTube" logo="/brand/youtube.png" name={p.figures.youtube.name} current={p.figures.youtube.current} previous={p.figures.youtube.previous} labels={YT_LABELS} help={YT_HELP} />}
          </div>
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

// Vista Social: the latest weekly snapshot for this client, with the change on the week before. Owners also set which Vista profiles belong here.
function VistaPanel({ data, clientId }: { data: VistaData; clientId: string }) {
  const [ids, setIds] = useState(data.mapped.join(", "));
  const [status, setStatus] = useState<string | null>(null);
  async function save() {
    setStatus(null);
    const profileIds = ids.split(/[\s,]+/).filter(Boolean).map(Number);
    const r = await fetch("/api/reports/vista-mapping", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId, profileIds }) });
    const d = await r.json().catch(() => ({}));
    setStatus(r.ok ? "Saved. The next weekly import will use these profiles." : d.error ?? "Couldn't save those profile IDs.");
  }
  const L = data.latest;
  const NET: Record<string, string> = { facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", linkedin: "LinkedIn", x: "X", threads: "Threads", pinterest: "Pinterest", snapchat: "Snapchat" };
  const LOGO: Record<string, string> = { facebook: "/brand/facebook.png", instagram: "/brand/instagram.png", tiktok: "/brand/tiktok.png", youtube: "/brand/youtube.png" };
  const ABBR: Record<string, string> = { facebook: "f", instagram: "IG", tiktok: "TT", youtube: "YT", linkedin: "in", x: "X", threads: "@", pinterest: "P", snapchat: "S" };
  const label = (n: string) => NET[n.toLowerCase()] ?? (n ? n[0].toUpperCase() + n.slice(1) : "Other");
  const badge = (n: string) => LOGO[n.toLowerCase()] ? (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img src={LOGO[n.toLowerCase()]} alt="" width={32} height={32} style={{ width: 32, height: 32, flex: "none", objectFit: "contain" }} />
  ) : (
    <span aria-hidden style={{ width: 40, height: 40, borderRadius: 20, background: "var(--panel-3)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 650, fontSize: 13, flex: "none" }}>{ABBR[n.toLowerCase()] ?? (n[0] ?? "?").toUpperCase()}</span>
  );
  // one card of metric rows: a platform, or the total across all of them
  const metricCard = (key: string, title: string, sub: string | null, values: Record<string, number>, icon: React.ReactNode) => (
    <section key={key} className="csec home-panel" style={{ margin: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 8 }}>
        {icon}
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 650, lineHeight: 1.2 }}>{title}</div>
          {sub && <div className="badge" style={{ margin: "2px 0 0", fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sub}</div>}
        </div>
      </div>
      <div className="badge" style={{ margin: "10px 0 2px", fontSize: 12 }}>This week</div>
      {Object.keys(VISTA_LABELS).map((k) => (
        <div key={k} style={{ display: "flex", justifyContent: "space-between", padding: "9px 0", borderTop: "1px solid var(--line)", fontSize: 14 }}>
          <span>{VISTA_LABELS[k]}<span className="badge" style={{ display: "block", fontSize: 12 }}>{VISTA_HELP[k]}</span></span><strong style={{ fontWeight: 600 }}>{(values[k] ?? 0).toLocaleString()}</strong>
        </div>
      ))}
    </section>
  );
  return (
    <section className="csec" style={{ marginBottom: 26 }}>
      <div className="csec-head"><h2 className="csec-name">Social Media</h2>{L && <span className="badge">Week of {L.weekStart} to {L.weekEnd}</span>}</div>
      {L ? (
        <>
          <div className="report-grid">
            {L.profiles.map((p) => metricCard(String(p.profileId), label(p.network), p.username ? `@${p.username}` : p.name.replace(/\s*\([^)]*\)\s*$/, ""), p as unknown as Record<string, number>, badge(p.network)))}
            {L.profiles.length > 1 && metricCard("all", "All platforms", `${L.profiles.length} accounts`, L.totals, <span aria-hidden style={{ width: 32, height: 32, borderRadius: 16, background: "var(--accent)", color: "var(--on-accent)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 650, fontSize: 13, flex: "none" }}>All</span>)}
          </div>
          <p className="badge" style={{ margin: "12px 0 0" }}>Taken {new Date(L.takenAt).toLocaleString()}.</p>
        </>
      ) : <p className="badge" style={{ margin: 0 }}>No weekly Vista figures yet. They appear here after the first weekly import.</p>}
      {data.isOwner && (
        <div style={{ marginTop: 16, display: "grid", gap: 8, maxWidth: 560 }}>
          <label className="field"><span>Vista profile IDs for this client (comma separated)</span>
            <input value={ids} onChange={(e) => setIds(e.target.value)} placeholder="e.g. 842233, 842234" />
          </label>
          <div><button className="primary" onClick={save}>Save profile IDs</button>{status && <span className="badge" style={{ marginLeft: 12 }} role="status">{status}</span>}</div>
        </div>
      )}
    </section>
  );
}
