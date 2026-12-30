"use client";
import Link from "next/link";
import { useState } from "react";
import type { Figures, Option, Provider } from "@/lib/reports/google";
import type { VistaProfile } from "@/lib/reports/vista";
import { isYouTube } from "@/lib/reports/networks";

type VistaData = {
  managed: boolean; mapped: number[]; isOwner: boolean; sample: boolean; previousProfiles: VistaProfile[];
  latest: { weekStart: string; weekEnd: string; takenAt: number; profiles: VistaProfile[]; totals: Record<string, number> } | null;
};
// Plain-language labels; the explanation sits under each name, and in the tooltip.
const VISTA_LABELS: Record<string, string> = { followers: "Followers", reach: "Reach", impressions: "Impressions", engagement: "Engagement", views: "Video views", profile_views: "Profile visits", comments: "Comments" };
const VISTA_HELP: Record<string, string> = { followers: "People following the account at the end of the week", reach: "Different people who saw your posts", impressions: "Times your posts were shown, including repeat views", engagement: "Likes, comments and shares", views: "Times your videos were played", profile_views: "Times someone opened your profile", comments: "Comments left on your posts" };

export type ReportsProps = {
  clients: { id: string; name: string }[]; selected: string; configured: boolean; connected: boolean;
  targets: Record<Provider, Option | null>; options: { youtube: Option[]; error: string | null } | null;
  figures: Figures | null; notice: string | null; message: string | null;
  vista: VistaData; clientId: string;
};

const YT_LABELS: Record<string, string> = { views: "Views", estimatedMinutesWatched: "Minutes watched", subscribersGained: "New subscribers", likes: "Likes" };
const YT_HELP: Record<string, string> = { views: "Times your videos were played", estimatedMinutesWatched: "Total time people spent watching", subscribersGained: "People who subscribed in the period", likes: "Likes on your videos" };

// Platform names and icons for the Vista cards. Networks without a logo get a letter badge.
const NET: Record<string, string> = { facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube", linkedin: "LinkedIn", x: "X", threads: "Threads", pinterest: "Pinterest", snapchat: "Snapchat" };
const LOGO: Record<string, string> = { facebook: "/brand/facebook.png", instagram: "/brand/instagram.png", tiktok: "/brand/tiktok.png", youtube: "/brand/youtube.png" };
const ABBR: Record<string, string> = { facebook: "f", instagram: "IG", tiktok: "TT", youtube: "YT", linkedin: "in", x: "X", threads: "@", pinterest: "P", snapchat: "S" };
const networkName = (n: string) => NET[n.toLowerCase()] ?? (n ? n[0].toUpperCase() + n.slice(1) : "Other");
function networkIcon(n: string) {
  return LOGO[n.toLowerCase()] ? (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img src={LOGO[n.toLowerCase()]} alt="" width={32} height={32} style={{ width: 32, height: 32, flex: "none", objectFit: "contain" }} />
  ) : (
    <span aria-hidden style={{ width: 40, height: 40, borderRadius: 20, background: "var(--panel-3)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 650, fontSize: 13, flex: "none" }}>{ABBR[n.toLowerCase()] ?? (n[0] ?? "?").toUpperCase()}</span>
  );
}
const handleOf = (p: VistaProfile) => (p.username ? `@${p.username}` : p.name.replace(/\s*\([^)]*\)\s*$/, ""));

// Adds up the Vista metrics across a set of profiles.
function sumOf(profiles: VistaProfile[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of Object.keys(VISTA_LABELS)) out[k] = profiles.reduce((s, p) => s + ((p as unknown as Record<string, number>)[k] ?? 0), 0);
  return out;
}

// One card of metric rows: a platform, or the total across several.
// The change against the previous period, as an arrow and a percentage. Nothing shows when there is no earlier figure.
function Change({ now, before }: { now: number; before: number | null }) {
  if (before == null) return null;
  if (!before) return now ? <span className="chg chg-up">new</span> : null;
  const p = Math.round(((now - before) / before) * 100);
  if (p === 0) return <span className="chg">0%</span>;
  return <span className={`chg ${p > 0 ? "chg-up" : "chg-down"}`}>{p > 0 ? "↑" : "↓"} {Math.abs(p)}%</span>;
}

// A card per platform, as laid out in the mockup: the platform header, then one row of metrics.
function PlatformCard({ icon, title, sub, labels, help, values, before }: {
  icon: React.ReactNode; title: string; sub: string | null;
  labels: Record<string, string>; help: Record<string, string>;
  values: Record<string, number>; before: Record<string, number> | null;
}) {
  return (
    <section className="csec home-panel platform-card" style={{ margin: 0 }}>
      <div className="platform-head">
        {icon}
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 17, fontWeight: 650, lineHeight: 1.2 }}>{title}</div>
          {sub && <div className="badge" style={{ margin: "2px 0 0", fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sub}</div>}
        </div>
      </div>
      <div className="platform-metrics">
        {Object.keys(labels).map((k) => {
          const now = values[k] ?? 0;
          return (
            <div key={k} className="platform-metric" title={help[k]}>
              <strong className="platform-label">{labels[k]}</strong>
              <span className="platform-value">{now.toLocaleString()} <Change now={now} before={before ? before[k] ?? 0 : null} /></span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// The social cards' earlier-week figures for the same profile, if there were any.
function previousFor(previous: VistaProfile[], profileId: number): Record<string, number> | null {
  const hit = previous.find((x) => x.profileId === profileId);
  return hit ? (hit as unknown as Record<string, number>) : null;
}

// The YouTube report from Google: last 28 days now against the 28 days before, as a card in the YouTube section.
// The Google YouTube figures, last 28 days against the 28 days before.
function YouTubeCard({ name, current, previous }: { name: string; current: Record<string, number>; previous: Record<string, number> }) {
  return (
    <PlatformCard
      icon={/* eslint-disable-next-line @next/next/no-img-element */ <img src="/brand/youtube.png" alt="" width={36} height={36} style={{ width: 36, height: 36, flex: "none", objectFit: "contain" }} />}
      title={name} sub="Last 28 days" labels={YT_LABELS} help={YT_HELP} values={current} before={previous} />
  );
}

// The Reports page: connect the client's Google account, choose the property and channel, and read the last 28 days.
export default function ReportsView(p: ReportsProps) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pick, setPick] = useState({ youtube: "" });

  async function connect() {
    setBusy(true); setErr(null);
    const r = await fetch("/api/reports/google/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId: p.selected }) });
    const d = await r.json().catch(() => ({}));
    if (r.ok && d.url) { window.location.assign(d.url); return; }
    setBusy(false); setErr(d.error ?? "Couldn't start the Google sign-in. Please try again.");
  }
  async function save() {
    setBusy(true); setErr(null);
    for (const provider of ["youtube"] as Provider[]) {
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

  const needPick = p.connected && p.options && !p.targets.youtube;
  const ytFigures = p.figures?.youtube ?? null;
  const reconnect = !p.connected || !!p.figures?.reconnect;
  // When a YouTube channel is connected, its Google report is the YouTube figure; Vista YouTube profiles show only without one.
  const ytProfiles = ytFigures ? [] : (p.vista.latest?.profiles.filter((x) => isYouTube(x.network)) ?? []);
  const notice = p.notice === "denied" ? "The Google sign-in was cancelled, so nothing was connected." : p.notice === "forbidden" ? "You don't have access to that client's reports." : p.notice === "error" ? (p.message ?? "The Google sign-in didn't finish. Please try again.") : null;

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
          <p className="badge" style={{ margin: "0 0 14px" }}>Sign in with the Google account that has access to this client&apos;s YouTube channel. We only ask to read figures, never to change anything.</p>
          <button className="primary" disabled={busy || !p.configured} onClick={connect}>{busy ? "Opening Google…" : "Connect Google account"}</button>
        </section>
      ) : null}

      {p.connected && needPick && p.options && (
        <section className="csec home-panel">
          <div className="csec-head"><h2 className="csec-name">Choose what to show</h2></div>
          {p.options.error && <p className="err" style={{ marginBottom: 12 }}>{p.options.error}</p>}
          <div style={{ display: "grid", gap: 12, maxWidth: 560 }}>
            {!p.targets.youtube && (
              <label className="field"><span>YouTube channel</span>
                <select value={pick.youtube} onChange={(e) => setPick({ ...pick, youtube: e.target.value })}>
                  <option value="">{p.options.youtube.length ? "Choose a channel" : "No channels found on this account"}</option>
                  {p.options.youtube.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                </select>
              </label>
            )}
            <div><button className="primary" disabled={busy || !pick.youtube} onClick={save}>{busy ? "Saving…" : "Save choices"}</button></div>
          </div>
        </section>
      )}

      {p.vista.managed && <VistaPanel data={p.vista} clientId={p.clientId} />}

      {p.figures?.errors.map((e, i) => <p key={i} className="err" role="alert" style={{ marginBottom: 12 }}>{e}</p>)}

      {(ytFigures || ytProfiles.length > 0) && (
        <section className="csec" style={{ marginBottom: 26 }}>
          <div className="csec-head"><h2 className="csec-name">YouTube</h2>{ytFigures && <span className="badge">{ytFigures.name}</span>}</div>
          <div className="report-grid">
            {ytProfiles.map((x) => <PlatformCard key={`vista-${x.profileId}`} icon={networkIcon(x.network)} title={networkName(x.network)} sub={handleOf(x)} labels={VISTA_LABELS} help={VISTA_HELP} values={x as unknown as Record<string, number>} before={previousFor(p.vista.previousProfiles, x.profileId)} />)}
            {ytFigures && <YouTubeCard name={ytFigures.name} current={ytFigures.current} previous={ytFigures.previous} />}
          </div>
          {ytFigures && p.figures && (
            <>
              <p className="badge" style={{ margin: "12px 0 12px" }}>Updated {new Date(p.figures.fetchedAt).toLocaleString()}. Figures refresh about every six hours.</p>
              <button className="linkbtn" disabled={busy} onClick={disconnect}>Disconnect Google account</button>
            </>
          )}
        </section>
      )}

      {p.connected && !needPick && !ytFigures && !p.figures?.errors.length && (
        <p className="badge">Figures will show up here shortly.</p>
      )}
    </div></div>
  );
}

// Vista Social: the latest weekly snapshot for this client's social accounts (YouTube is shown in its own section), with owner controls for the profile IDs and sample figures.
function VistaPanel({ data, clientId }: { data: VistaData; clientId: string }) {
  const [ids, setIds] = useState(data.mapped.join(", "));
  const [status, setStatus] = useState<string | null>(null);
  const [sampleBusy, setSampleBusy] = useState(false);
  async function toggleSample() {
    setSampleBusy(true);
    await fetch("/api/reports/sample", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId, on: !data.sample }) });
    window.location.reload();
  }
  async function save() {
    setStatus(null);
    const profileIds = ids.split(/[\s,]+/).filter(Boolean).map(Number);
    const r = await fetch("/api/reports/vista-mapping", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientId, profileIds }) });
    const d = await r.json().catch(() => ({}));
    setStatus(r.ok ? "Saved. The next weekly import will use these profiles." : d.error ?? "Couldn't save those profile IDs.");
  }
  const L = data.latest;
  const social = L ? L.profiles.filter((x) => !isYouTube(x.network)) : [];
  const previousSocial = data.previousProfiles.filter((x) => !isYouTube(x.network));
  return (
    <section className="csec" style={{ marginBottom: 26 }}>
      <div className="csec-head"><h2 className="csec-name">Social Media</h2>{data.sample && <span className="status-pill s-in_review">Sample figures</span>}{L && <span className="badge">Week of {L.weekStart} to {L.weekEnd}</span>}</div>
      {L && social.length > 0 ? (
        <>
          <div className="report-grid">
            {social.map((x) => <PlatformCard key={String(x.profileId)} icon={networkIcon(x.network)} title={networkName(x.network)} sub={handleOf(x)} labels={VISTA_LABELS} help={VISTA_HELP} values={x as unknown as Record<string, number>} before={previousFor(data.previousProfiles, x.profileId)} />)}
            {social.length > 1 && <PlatformCard key="all" icon={<span aria-hidden style={{ width: 36, height: 36, borderRadius: 18, background: "var(--accent)", color: "var(--on-accent)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 650, fontSize: 13, flex: "none" }}>All</span>} title="All platforms" sub={`${social.length} accounts`} labels={VISTA_LABELS} help={VISTA_HELP} values={sumOf(social)} before={data.previousProfiles.length ? sumOf(previousSocial) : null} />}
          </div>
          <p className="badge" style={{ margin: "12px 0 0" }}>Taken {new Date(L.takenAt).toLocaleString()}.</p>
        </>
      ) : <p className="badge" style={{ margin: 0 }}>{L ? "No social accounts in this week's Vista figures." : "No weekly Vista figures yet. They appear here after the first weekly import."}</p>}
      {data.isOwner && (
        <div style={{ marginTop: 16, display: "grid", gap: 8, maxWidth: 560 }}>
          <label className="field"><span>Vista profile IDs for this client (comma separated)</span>
            <input value={ids} onChange={(e) => setIds(e.target.value)} placeholder="e.g. 842233, 842234" />
          </label>
          <div><button className="primary" onClick={save}>Save profile IDs</button>{status && <span className="badge" style={{ marginLeft: 12 }} role="status">{status}</span>}</div>
          <div style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
            <button disabled={sampleBusy} onClick={toggleSample}>{data.sample ? "Stop showing sample figures" : "Show sample figures for demos"}</button>
            <p className="badge" style={{ margin: "6px 0 0" }}>Sample figures are made up. Use them to show the team what the page will look like. Turning them off shows the real figures again.</p>
          </div>
        </div>
      )}
    </section>
  );
}
