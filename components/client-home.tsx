import Link from "next/link";
import ProjectCards from "./project-cards";
import MessageTeam from "./message-team";
import type { Card } from "@/lib/dashboard";

export type NextSession = { startAt: string; endAt: string; roomName: string; manageUrl: string | null; calendarUrl: string | null };
export type ReviewProject = { id: string; name: string; files: number; updated: string };
export type Switch = { id: string; name: string; logoUrl: string | null };
export type Need = { text: string; href: string };
export type HomeReports = { href: string; items: { label: string; now: number; before: number }[]; note: string | null };
const pct = (now: number, before: number) => (before ? `${Math.round(((now - before) / before) * 100) > 0 ? "+" : ""}${Math.round(((now - before) / before) * 100)}%` : now ? "new" : "");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const clock = (s: string) => { const h = Number(s.slice(11, 13)); return `${h % 12 || 12}:${s.slice(14, 16)} ${h < 12 ? "AM" : "PM"}`; };
const day = (s: string) => `${MONTHS[Number(s.slice(5, 7)) - 1]} ${Number(s.slice(8, 10))}, ${s.slice(0, 4)}`;

export type HomeProps = {
  greeting: string; firstName: string; needName: boolean; settingsHref: string;
  switcher: Switch[]; selected: string;
  needs: Need[]; changes: { total: number; items: Need[] } | null; lastOpened: { id: string; name: string; project: string } | null;
  projectsOn: boolean; reviewOn: boolean; dashboards: Card[]; reviewProjects: ReviewProject[];
  upcoming: NextSession[]; bookingCount: number; messageClients: { id: string; name: string }[];
  reports: HomeReports | null;
};

// The client's home: what needs them first, then what changed, their projects, and their studio bookings.
export default function ClientHome(p: HomeProps) {
  const next = p.upcoming[0];
  const projectsLink = p.reviewOn ? "/?view=list" : "/projects";
  const chip = (on: boolean) => ({ display: "inline-flex", alignItems: "center", gap: 8, padding: "6px 12px", borderRadius: 999, border: "1px solid var(--line-2)", background: on ? "var(--accent)" : "transparent", color: on ? "var(--on-accent)" : "var(--text)", textDecoration: "none", fontSize: 13, fontWeight: on ? 600 : 500 }) as const;
  const rowStyle = { display: "block", padding: "12px 14px", textDecoration: "none", color: "inherit" } as const;
  return (
    <div className="content"><div className="page">
      <h1 style={{ marginBottom: 14 }}>{p.greeting}{p.firstName ? `, ${p.firstName}` : ""}!</h1>

      <div className="home-grid">
      <div className="home-main">
      {p.needName && (
        <div className="banner" style={{ borderRadius: 10, marginBottom: 20 }}>Add your name so your team knows who they&apos;re working with. <Link href={p.settingsHref}>Add your name</Link></div>
      )}

      {p.switcher.length > 1 && (
        <nav aria-label="Clients" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 24 }}>
          <Link href="/" style={chip(!p.selected)}>All clients</Link>
          {p.switcher.map((c) => (
            <Link key={c.id} href={`/?client=${c.id}`} style={chip(p.selected === c.id)} aria-current={p.selected === c.id ? "true" : undefined}>
              {c.logoUrl
                ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={c.logoUrl} alt="" width={20} height={20} style={{ borderRadius: 5, objectFit: "contain", background: "#fff" }} />
                : <span aria-hidden style={{ width: 20, height: 20, borderRadius: 5, background: "var(--panel-3)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 11 }}>{c.name[0]}</span>}
              {c.name}
            </Link>
          ))}
        </nav>
      )}

      <section className="csec home-panel attention">
        <div className="csec-head"><h2 className="csec-name">Needs Your Attention</h2>{p.needs.length > 0 && <span className="badge">{p.needs.length}</span>}</div>
        {p.needs.length === 0 ? <p className="badge" style={{ margin: 0 }}>You&apos;re all caught up.</p> : (
          <div style={{ display: "grid", gap: 6, maxWidth: 820 }}>
            {p.needs.map((n, i) => <Link key={i} href={n.href} className="vrow" style={rowStyle}>{n.text}</Link>)}
          </div>
        )}
      </section>

      {p.changes && p.changes.total > 0 && (
        <section className="csec home-panel">
          <div className="csec-head"><h2 className="csec-name">Since your last visit</h2><span className="badge">{p.changes.total} {p.changes.total === 1 ? "update" : "updates"}</span></div>
          <div style={{ display: "grid", gap: 6, maxWidth: 820 }}>
            {p.changes.items.map((c, i) => <Link key={i} href={c.href} className="vrow" style={rowStyle}>{c.text}</Link>)}
            {p.changes.total > p.changes.items.length && <p className="badge" style={{ margin: "4px 0 0" }}>and {p.changes.total - p.changes.items.length} more, in each project</p>}
          </div>
        </section>
      )}

      {p.lastOpened && (
        <section className="csec home-panel">
          <div className="csec-head"><h2 className="csec-name">Pick up where you left off</h2></div>
          <Link href={`/asset/${p.lastOpened.id}`} className="vrow" style={{ ...rowStyle, maxWidth: 820 }}>
            <strong style={{ fontSize: 14 }}>{p.lastOpened.name}</strong> <span className="badge" style={{ marginLeft: 8 }}>{p.lastOpened.project}</span>
          </Link>
        </section>
      )}

      {(p.projectsOn || p.reviewOn) && (
        <section className="csec home-panel">
          <div className="csec-head"><h2 className="csec-name">Your projects</h2><span className="spacer" /><Link href={projectsLink} className="btn-like">View all</Link></div>
          {p.dashboards.length > 0 ? <ProjectCards cards={p.dashboards.slice(0, 4)} owner={false} />
            : p.reviewProjects.length > 0 ? (
              <div style={{ display: "grid", gap: 8, maxWidth: 820 }}>
                {p.reviewProjects.map((r) => (
                  <Link key={r.id} href={`/project/${r.id}`} className="vrow" style={{ ...rowStyle, padding: "14px 16px" }}>
                    <strong style={{ fontSize: 14 }}>{r.name}</strong>
                    <span className="badge" style={{ marginLeft: 10 }}>{r.files} {r.files === 1 ? "file" : "files"}, updated {r.updated}</span>
                  </Link>
                ))}
              </div>
            ) : <p className="badge" style={{ margin: 0 }}>Your projects will show up here as they&apos;re set up.</p>}
        </section>
      )}

      <section className="csec home-panel">
        <div className="csec-head"><h2 className="csec-name">Your studio bookings</h2><span className="spacer" /><Link href="/bookings" className="btn-like">View all</Link><Link href="/book" className="btn-like primary">Book a session</Link></div>
        {next ? (
          <div className="vrow" style={{ display: "block", maxWidth: 820 }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <span className="badge">Next session</span>
              <strong>{day(next.startAt)}, {clock(next.startAt)} to {clock(next.endAt)}</strong>
              <span>{next.roomName}</span>
              <span style={{ flex: 1 }} />
              {next.calendarUrl && <a href={next.calendarUrl} className="btn-like">Add to calendar</a>}
              {next.manageUrl && <a href={next.manageUrl} className="btn-like">Reschedule or cancel</a>}
            </div>
            {p.upcoming.length > 1 && <p className="badge" style={{ margin: "8px 0 0" }}>{p.upcoming.length - 1} more coming up</p>}
          </div>
        ) : <p className="badge" style={{ margin: 0 }}>{p.bookingCount > 0 ? "Nothing coming up. Past sessions are under View all." : "Nothing booked yet."}</p>}
      </section>

      {p.messageClients.length > 0 && (
        <section className="csec home-panel">
          <div className="csec-head"><h2 className="csec-name">Message the team</h2></div>
          <MessageTeam clients={p.messageClients} />
        </section>
      )}
      </div>
      <aside className="home-side" aria-label="Reports">{p.reports && <SideReports reports={p.reports} />}</aside>
      </div>
    </div></div>
  );
}

// The right-hand column: Google Analytics and YouTube, shown as the headline figures for the chosen client.
function SideReports({ reports }: { reports: HomeReports }) {
  const ga = reports.items.filter((i) => !i.label.startsWith("YouTube"));
  const yt = reports.items.filter((i) => i.label.startsWith("YouTube"));
  const tile = (i: { label: string; now: number; before: number }) => (
    <div key={i.label} className="stat-tile">
      <div className="badge" style={{ margin: 0 }}>{i.label}, last 28 days</div>
      <div style={{ fontSize: 26, fontWeight: 650, margin: "6px 0 2px" }}>{i.now.toLocaleString()}</div>
      <div className="badge" style={{ margin: 0 }}>{pct(i.now, i.before)} on the 28 days before</div>
    </div>
  );
  return (
    <>
      {ga.length > 0 && (
        <section className="csec home-panel">
          <div className="csec-head">{/* eslint-disable-next-line @next/next/no-img-element */}<img src="/brand/google-analytics.png" alt="Google Analytics" style={{ height: 20, width: "auto" }} /><span className="spacer" /><Link href={reports.href} className="btn-like">See all</Link></div>
          <div className="stat-stack">{ga.map(tile)}</div>
        </section>
      )}
      {yt.length > 0 && (
        <section className="csec home-panel">
          <div className="csec-head">{/* eslint-disable-next-line @next/next/no-img-element */}<img src="/brand/youtube.png" alt="YouTube" style={{ height: 20, width: 20 }} /><span className="spacer" /><Link href={reports.href} className="btn-like">See all</Link></div>
          <div className="stat-stack">{yt.map(tile)}</div>
        </section>
      )}
      {ga.length === 0 && yt.length === 0 && (
        <section className="csec home-panel">
          <div className="csec-head"><h2 className="csec-name">Reports</h2><span className="spacer" /><Link href={reports.href} className="btn-like">See all</Link></div>
          <p className="badge" style={{ margin: 0 }}>{reports.note}</p>
        </section>
      )}
    </>
  );
}
