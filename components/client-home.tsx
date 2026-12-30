import { CONTACTS } from "@/lib/contacts";
import { featureOn } from "@/lib/features";
import Link from "next/link";
import ProjectCards from "./project-cards";
import ApproveButton from "./approve-button";
import ChatLauncher from "./chat-launcher";
import type { Card } from "@/lib/dashboard";
import type { ManageView } from "@/lib/studio/manage";
import BookingRow from "./booking-row";

// eventUrl opens the session in Google Calendar, in a new tab
export type NextSession = { startAt: string; endAt: string; roomName: string; clientName: string; status: string; priceLabel: string | null; flagLabel: string | null; token: string | null; view: ManageView | null; calendarUrl: string | null; eventUrl: string | null };
export type ReviewProject = { id: string; name: string; files: number; updated: string };
export type Switch = { id: string; name: string; logoUrl: string | null };
export type Need = { text: string; href: string; assetId?: string };
export type ReportSection = { items: { label: string; now: number; before: number }[]; note: string | null; period?: string };
export type HomeReports = { href: string; yt: ReportSection; social: ReportSection };
const pct = (now: number, before: number) => (before ? `${Math.round(((now - before) / before) * 100) > 0 ? "+" : ""}${Math.round(((now - before) / before) * 100)}%` : now ? "new" : "");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const clock = (s: string) => { const h = Number(s.slice(11, 13)); return `${h % 12 || 12}:${s.slice(14, 16)} ${h < 12 ? "AM" : "PM"}`; };
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const longDay = (d: string) => { const [y, m, dd] = d.split("-").map(Number); return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]}, ${MONTHS[m - 1]} ${dd}`; };

export type HomeProps = {
  greeting: string; firstName: string; needName: boolean; settingsHref: string;
  switcher: Switch[]; selected: string;
  needs: Need[]; changes: { total: number; items: Need[] } | null; lastOpened: { id: string; name: string; project: string } | null;
  projectsOn: boolean; reviewOn: boolean; dashboards: Card[]; reviewProjects: ReviewProject[];
  upcoming: NextSession[]; bookingCount: number;
  // setup progress, what we're doing for each client, the team's office-hours status, and the live chat
  progress: { done: number; total: number } | null;
  services: { client: string; items: string[] }[];
  team: { open: boolean; hours: string };
  chat: { clientId: string; open: boolean; messages: import("./chat-thread").ThreadMessage[]; hours: string } | null;
  reports: HomeReports | null;
};

// The client's home: what needs them first, then what changed, their projects, and their studio bookings.
export default function ClientHome(p: HomeProps) {
  const projectsLink = p.reviewOn ? "/?view=list" : "/projects";
  const chip = (on: boolean) => ({ display: "inline-flex", alignItems: "center", gap: 8, padding: "6px 12px", borderRadius: 999, border: "1px solid var(--line-2)", background: on ? "var(--accent)" : "transparent", color: on ? "var(--on-accent)" : "var(--text)", textDecoration: "none", fontSize: 13, fontWeight: on ? 600 : 500 }) as const;
  const rowStyle = { display: "block", padding: "12px 14px", textDecoration: "none", color: "inherit" } as const;
  // Every booking uses the shared row, the same layout and actions as the team's studio page.
  const STATUS: Record<string, { label: string; cls: string }> = { confirmed: { label: "Confirmed", cls: "s-approved" }, pending: { label: "Holding", cls: "s-in_review" }, cancelled: { label: "Cancelled", cls: "s-on_hold" } };
  const bookingsPanel = (
        <section className="csec home-panel" style={{ maxWidth: "none" }}>
          <div className="csec-head"><h2 className="csec-name">Upcoming sessions</h2><span className="spacer" /><Link href="/bookings" className="btn-like">View all</Link><Link href="/book" className="btn-like primary">Book a session</Link></div>
          {p.upcoming.length === 0 ? <p className="badge" style={{ margin: 0 }}>{p.bookingCount > 0 ? "Nothing coming up. Past sessions are under View all." : "Nothing booked yet."}</p> : (
            <div style={{ display: "grid", gap: 6 }}>
              {p.upcoming.map((s) => {
                const st = STATUS[s.status] ?? STATUS.confirmed;
                return s.view && s.token ? (
                  <BookingRow key={s.token} mode="client" token={s.token} view={s.view} startAt={s.startAt} endAt={s.endAt} roomName={s.roomName} clientName={s.clientName}
                    actionsBelow status={s.status} statusLabel={st.label} statusCls={st.cls} priceLabel={s.priceLabel ?? undefined} flagLabel={s.flagLabel ?? undefined}
                    extra={s.calendarUrl ? <a href={s.calendarUrl} className="btn-like">Add to calendar</a> : undefined} />
                ) : (
                  <div key={s.startAt + s.roomName} className="vrow" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                    <strong style={{ minWidth: 150 }}>{clock(s.startAt)} to {clock(s.endAt)}</strong>
                    <span>{s.roomName}</span>
                    <span className="badge">{s.clientName}</span>
                    <span style={{ flex: 1 }} />
                    {s.eventUrl && <a href={s.eventUrl} target="_blank" rel="noopener noreferrer" className="btn-like">Open in Google Calendar</a>}
                  </div>
                );
              })}
            </div>
          )}
        </section>
  );
  if (!featureOn("homeExtras")) {
    return (
      <div className="content"><div className="page">
        <h1 style={{ marginBottom: 14 }}>{p.greeting}{p.firstName ? `, ${p.firstName}` : ""}!</h1>
        <div className="home-grid">
          <div className="home-main">
            {p.needName && (
              <div className="banner" style={{ borderRadius: 10, marginBottom: 20 }}>Add your name so your team knows who they&apos;re working with. <Link href={p.settingsHref}>Add your name</Link></div>
            )}
            {bookingsPanel}
          </div>
          <aside className="home-side" aria-label="Contact us">
            <section className="csec home-panel">
              <div className="csec-head"><h2 className="csec-name">Contact us</h2></div>
              {p.chat && <>
                <p className="badge" style={{ margin: "14px 0 8px" }}>{p.team.open ? <><span style={{ color: "var(--ok)" }}>●</span> Our team is in office hours now.</> : `Our team is out of office hours. Office hours: ${p.team.hours}.`}</p>
                <ChatLauncher chat={p.chat} />
              </>}
              {CONTACTS.map((c) => (
                <p key={c.email} className="badge" style={{ margin: "0 0 10px" }}><span style={{ textDecoration: "underline" }}>{c.label}</span><br /><a href={`mailto:${c.email}`}>{c.email}</a></p>
              ))}
            </section>
          </aside>
        </div>
      </div></div>
    );
  }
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
            {p.needs.map((n, i) => n.assetId
              ? <div key={i} className="vrow" style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px" }}>
                  <Link href={n.href} style={{ flex: 1, color: "inherit", textDecoration: "none" }}>{n.text}</Link>
                  <ApproveButton assetId={n.assetId} />
                </div>
              : <Link key={i} href={n.href} className="vrow" style={rowStyle}>{n.text}</Link>)}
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


      {p.progress && p.progress.total > 0 && p.progress.done < p.progress.total && (
        <section className="csec home-panel">
          <div className="csec-head"><h2 className="csec-name">Setting up your account</h2><span className="spacer" /><Link href="/onboarding" className="btn-like">Continue</Link></div>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div className="bar" style={{ flex: 1, maxWidth: 360 }} aria-hidden><i style={{ width: `${Math.round((p.progress.done / p.progress.total) * 100)}%` }} /></div>
            <span className="badge">{p.progress.done} of {p.progress.total} steps done</span>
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

      {p.services.length > 0 && (
        <section className="csec home-panel">
          <div className="csec-head"><h2 className="csec-name">What we&apos;re doing for you</h2></div>
          <div style={{ display: "grid", gap: 12 }}>
            {p.services.map((s) => (
              <div key={s.client}>
                {p.services.length > 1 && <strong style={{ fontSize: 14 }}>{s.client}</strong>}
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: p.services.length > 1 ? 6 : 0 }}>
                  {s.items.map((x) => <span key={x} className="pill">{x}</span>)}
                </div>
              </div>
            ))}
          </div>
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

      {bookingsPanel}

      </div>
      <aside className="home-side" aria-label="Reports">
        <section className="csec home-panel">
          <div className="csec-head"><h2 className="csec-name">Your team</h2></div>
          <p className="badge" style={{ margin: "0 0 8px" }}>Lasting Media · hello@lastingmedia.com</p>
          <p className="badge" style={{ margin: "0 0 10px" }}>{p.team.open ? <><span style={{ color: "var(--ok)" }}>●</span> Our team is in office hours now.</> : `Our team is out of office hours. Office hours: ${p.team.hours}.`}</p>
          <ChatLauncher chat={p.chat} />
        </section>
        {p.reports && <SideReports reports={p.reports} />}
      </aside>
      </div>
    </div></div>
  );
}

// The right-hand column: Socials and YouTube. Each shows its figures, or the reason they aren't showing yet.
function SideReports({ reports }: { reports: HomeReports }) {
  const section = (head: React.ReactNode, sec: ReportSection) => {
    const period = sec.period ?? "last 28 days";
    const before = period === "this week" ? "the week before" : "the 28 days before";
    return (
      <section className="csec home-panel">
        <div className="csec-head">{head}<span className="spacer" /><Link href={reports.href} className="btn-like">See all</Link></div>
        {sec.items.length > 0 ? (
          <div className="stat-stack">
            {sec.items.map((i) => (
              <div key={i.label} className="stat-tile">
                <div className="badge" style={{ margin: 0 }}>{i.label}, {period}</div>
                <div style={{ fontSize: 26, fontWeight: 650, margin: "6px 0 2px" }}>{i.now.toLocaleString()}</div>
                <div className="badge" style={{ margin: 0 }}>{pct(i.now, i.before)} on {before}</div>
              </div>
            ))}
          </div>
        ) : <p className="badge" style={{ margin: 0 }}>{sec.note}</p>}
      </section>
    );
  };
  return (
    <>
      {section(<h2 className="csec-name">Social media</h2>, reports.social)}
      {section(/* eslint-disable-next-line @next/next/no-img-element */ <img src="/brand/youtube.png" alt="YouTube" style={{ height: 20, width: 20 }} />, reports.yt)}
    </>
  );
}
