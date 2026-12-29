import { workspaceName } from "@/lib/settings";
import { redirect } from "next/navigation";
import ProjectsView from "@/components/projects-view";
import ThumbBackfill from "@/components/thumb-backfill";
import TopBar from "@/components/topbar";
import TeamHome from "@/components/team-home";
import { teamHomeData } from "@/lib/team-home";
import ClientHome, { type HomeReports, type Need, type NextSession, type ReviewProject } from "@/components/client-home";
import { awaitingMyApproval, changesSince, homeSeenAt, lastOpened, markHomeSeen, myClients } from "@/lib/home";
import { currentUser, type User } from "@/lib/auth";
import { pendingImageThumbs, pendingPdfThumbs } from "@/lib/assets";
import { timeAgo } from "@/lib/format";
import { listClients } from "@/lib/clients";
import { clientServices, hasService } from "@/lib/services";
import { listDashboards } from "@/lib/dashboard";
import { PROJECT_FILTERS, PROJECT_SORTS, listProjects, type ProjectFilter, type ProjectSort } from "@/lib/projects";
import { bookingsForCustomer } from "@/lib/studio/checkout";
import { nowLocal } from "@/lib/studio/time";
import { db } from "@/lib/db";
import { canReports, reportClients } from "@/lib/reports/access";
import { snapshotsFor, totalsOf } from "@/lib/reports/vista";
import { officeHoursText, officeOpen } from "@/lib/office-hours";
import { onboardingFor } from "@/lib/onboarding";
import { showcaseOf } from "@/lib/clients";
import { figures, isConnected, targetsFor } from "@/lib/reports/google";
import { chatFor } from "@/lib/messages";

export const dynamic = "force-dynamic";

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

// "Good morning" by the studio's clock, so the greeting matches the time people are actually booking in
function greeting(): string {
  const h = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: process.env.STUDIO_TIMEZONE || undefined }).format(new Date()));
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDay = (s: string) => `${MONTH_NAMES[Number(s.slice(5, 7)) - 1]} ${Number(s.slice(8, 10))}`;

// A client's home. What needs them comes first, then what changed since they were last here, the file they were on,
// their projects, and their studio bookings. `client` narrows it to one of their clients (the switcher).
async function clientHome(user: User, clientParam: string | undefined) {
  const clients = myClients(user.email);
  const selected = clients.find((c) => c.id === clientParam) ?? null;
  const clientId = selected?.id ?? null;

  const allDashboards = hasService(user, "projects") ? listDashboards(user) : [];
  const inClient = clientId ? new Set((db.prepare("SELECT id FROM projects WHERE client_id = ?").all(clientId) as { id: string }[]).map((r) => r.id)) : null;
  const dashboards = inClient ? allDashboards.filter((c) => inClient.has(c.id)) : allDashboards;
  const reviewOn = hasService(user, "review");
  const now = Date.now();
  const reviewProjects: ReviewProject[] = reviewOn && dashboards.length === 0
    ? listProjects(user, { filter: "active", sort: "name", clientId: clientId ?? undefined }).slice(0, 6).map((p) => ({ id: p.id, name: p.name, files: p.assets, updated: timeAgo(p.updatedAt, now) }))
    : [];

  const t = nowLocal();
  const mine = bookingsForCustomer(user.email);
  const confirmed = mine.filter((b) => b.status === "confirmed" && b.endAt >= t).reverse(); // soonest first
  const tokens = new Map((confirmed.length ? db.prepare(`SELECT id, manage_token FROM studio_bookings WHERE booking_type = 'public' AND id IN (${confirmed.map(() => "?").join(",")})`).all(...confirmed.map((b) => b.id)) as { id: number; manage_token: string }[] : []).map((r) => [r.id, r.manage_token]));
  const upcoming: NextSession[] = confirmed.map((b) => {
    const token = tokens.get(b.id);
    return { startAt: b.startAt, endAt: b.endAt, roomName: b.roomName, manageUrl: token ? `/booking/${token}` : null, calendarUrl: token ? `/api/booking/${token}/ics` : null };
  });

  const needs: Need[] = [
    ...(reviewOn ? awaitingMyApproval(user, clientId) : []).map((a) => ({ text: `Review and approve ${a.name} (${a.project})`, href: `/asset/${a.id}`, assetId: a.id })),
    ...dashboards.filter((c) => c.ready > 0).map((c) => ({ text: `${c.ready} ${c.ready === 1 ? "file is" : "files are"} ready for your review in ${c.name}`, href: `/projects/${c.id}` })),
    ...mine.filter((b) => b.status === "confirmed" && b.paymentFlag).map((b) => {
      const token = tokens.get(b.id);
      return { text: `Payment needed for your session on ${shortDay(b.startAt)}`, href: token ? `/booking/${token}` : "/bookings" };
    }),
  ];

  // a client who hasn't connected their Google account yet has an action to take
  const googleFor = clientId ? (canReports(user, clientId) ? clientId : null) : (reportClients(user)[0]?.id ?? null);
  if (googleFor && !isConnected(googleFor)) needs.push({ text: "Connect your Google account to see your Google Analytics and YouTube figures", href: "/reports" });

  // "since your last visit" is measured from the previous time this page was opened; opening it now resets that
  const prev = homeSeenAt(user.email);
  const changes = prev ? changesSince(user, prev, clientId) : null;
  markHomeSeen(user.email);

  // the right-hand column: Socials, YouTube and Google Analytics. Each shows its headline figures, or says what's missing.
  const reportFor = clientId ? (canReports(user, clientId) ? clientId : null) : (reportClients(user)[0]?.id ?? null);
  const href = reportFor && (reportFor === clientId || clients.length <= 1) ? "/reports" : reportFor ? `/reports?client=${reportFor}` : "/reports";
  let reports: HomeReports;
  if (!reportFor) {
    const off = "Reports aren't switched on for you yet.";
    reports = { href, ga: { items: [], note: off }, yt: { items: [], note: off }, social: { items: [], note: off } };
  } else {
    const connected = isConnected(reportFor);
    const t = targetsFor(reportFor);
    const f = connected && (t.ga4 || t.youtube) ? await figures(reportFor).catch(() => null) : null;
    const ga: { label: string; now: number; before: number }[] = [];
    if (f?.ga4) ga.push({ label: "Sessions", now: f.ga4.current.sessions ?? 0, before: f.ga4.previous.sessions ?? 0 }, { label: "Users", now: f.ga4.current.users ?? 0, before: f.ga4.previous.users ?? 0 });
    const yt: { label: string; now: number; before: number }[] = [];
    if (f?.youtube) yt.push({ label: "Views", now: f.youtube.current.views ?? 0, before: f.youtube.previous.views ?? 0 });
    const googleNote = !connected ? "Connect your Google account on the Reports page to see these figures."
      : f?.reconnect ? "Google needs you to connect again before figures can show."
      : !t.ga4 ? "Choose a Google Analytics property on the Reports page." : null;
    const ytNote = !connected ? "Connect your Google account on the Reports page to see these figures."
      : f?.reconnect ? "Google needs you to connect again before figures can show."
      : !t.youtube ? "Choose a YouTube channel on the Reports page." : null;
    const snap = snapshotsFor(reportFor, 2);
    const cur = snap[0] ? totalsOf(snap[0].profiles) : null, prev = snap[1] ? totalsOf(snap[1].profiles) : null;
    const social = cur ? [
      { label: "Followers", now: cur.followers, before: prev?.followers ?? 0 },
      { label: "Reach", now: cur.reach, before: prev?.reach ?? 0 },
      { label: "Engagement", now: cur.engagement, before: prev?.engagement ?? 0 },
    ] : [];
    reports = {
      href,
      ga: { items: ga, note: googleNote },
      yt: { items: yt, note: ytNote },
      social: { items: social, note: social.length ? null : "Vista figures appear here after the first weekly import.", period: "this week" },
    };
  }
  // setup progress across this person's clients (the form steps they fill in)
  const forms = clients.flatMap((c) => onboardingFor(c.id).steps.filter((st) => st.kind === "form"));
  const progress = forms.length ? { done: forms.filter((st) => st.status === "done").length, total: forms.length } : null;
  // what we're doing for each client, from the services checked on their details
  const services = clients.map((c) => ({ client: c.name, items: showcaseOf((db.prepare("SELECT showcase FROM clients WHERE id = ?").get(c.id) as { showcase: string | null } | undefined)?.showcase) })).filter((x) => x.items.length > 0);
  const chatClientId = clientId ?? clients[0]?.id ?? null;
  const chat = chatClientId ? { clientId: chatClientId, ...chatFor(chatClientId, user.email), hours: officeHoursText() } : null;
  return (
    <>
      <TopBar centerSearch brand="Lasting Media" />
      <ClientHome greeting={greeting()} firstName={(user.name ?? "").trim().split(/\s+/)[0] ?? ""} needName={!(user.name ?? "").trim()} settingsHref="/settings"
        switcher={clients} selected={clientId ?? ""} needs={needs}
        changes={changes && { total: changes.total, items: changes.items }} lastOpened={lastOpened(user)}
        projectsOn={hasService(user, "projects") || reviewOn} reviewOn={reviewOn} dashboards={dashboards} reviewProjects={reviewProjects}
        upcoming={upcoming} bookingCount={mine.length} reports={reports}
        progress={progress} services={services} team={{ open: officeOpen(), hours: officeHoursText() }} chat={chat} />
    </>
  );
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const sp = await searchParams;
  // clients land on their home; the review list (the Projects item for review clients) is the same page with ?view=list
  // the team and clients without Review land on the home page; the review list only exists while Review is on
  // the team and admins (with Review off) get the studio home: today's sessions and what needs attention
  if (user.owner && !hasService(user, "review")) {
    const d = teamHomeData();
    return (
      <TeamHome greeting={greeting()} firstName={(user.name ?? "").trim().split(/\s+/)[0] ?? ""} isAdmin={!!user.admin}
        todayLabel={new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric" }).format(new Date())}
        sessions={d.sessions} upcoming={d.upcoming} attention={d.attention} awaiting={d.awaiting} />
    );
  }
  if (!hasService(user, "review") || (!user.owner && one(sp.view) !== "list")) return clientHome(user, one(sp.client));
  if (!hasService(user, "review")) redirect("/");

  // every value from the URL is checked against a whitelist before it is used
  const filter = (PROJECT_FILTERS.find((f) => f === one(sp.filter)) ?? "active") as ProjectFilter;
  const sort = (PROJECT_SORTS.find((s) => s === one(sp.sort)) ?? "name") as ProjectSort;
  const view = one(sp.view) === "list" ? "list" : "grid";

  const now = Date.now();
  const projects = listProjects(user, { filter, sort }).map((p) => ({ ...p, updated: timeAgo(p.updatedAt, now) }));

  return (
    <>
      <TopBar centerSearch brand="Lasting Media" />
      <div className="content">
        <div className="page">
          {user.owner && <ThumbBackfill images={pendingImageThumbs()} pdfs={pendingPdfThumbs()} />}
          <ProjectsView projects={projects} clients={listClients(user).map((c) => ({ id: c.id, name: c.name, internal: c.internal, archived: c.archived, projects: c.projects, people: c.people, logoUrl: c.logoUrl, clientType: c.clientType, services: c.showcase, updatedAt: c.updatedAt, updated: timeAgo(c.updatedAt, now) }))} filter={filter} sort={sort} view={view} owner={user.owner} workspace={workspaceName()} />
        </div>
      </div>
    </>
  );
}
