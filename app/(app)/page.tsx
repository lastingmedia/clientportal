import { workspaceName } from "@/lib/settings";
import { redirect } from "next/navigation";
import ProjectsView from "@/components/projects-view";
import ThumbBackfill from "@/components/thumb-backfill";
import TopBar from "@/components/topbar";
import { currentUser } from "@/lib/auth";
import { pendingImageThumbs, pendingPdfThumbs } from "@/lib/assets";
import { timeAgo } from "@/lib/format";
import { listClients } from "@/lib/clients";
import { SERVICES, clientServices, hasService } from "@/lib/services";
import { listDashboards } from "@/lib/dashboard";
import ProjectCards from "@/components/project-cards";
import { PROJECT_FILTERS, PROJECT_SORTS, listProjects, type ProjectFilter, type ProjectSort } from "@/lib/projects";

export const dynamic = "force-dynamic";

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function Dashboard({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  // a client whose account has no Review service has no projects to show; this becomes their portal home as modules arrive
  // a client's projects (their stage, dates and deliverables) show on their home page; the team sees them on the Projects page
  const dashboards = !user.owner && hasService(user, "projects") ? listDashboards(user) : [];
  const projectsSection = (heading: string, empty: string) => (
    <section className="csec">
      <div className="csec-head"><h2 className="csec-name">{heading}</h2></div>
      {dashboards.length === 0 ? <p className="badge" style={{ margin: 0 }}>{empty}</p> : <ProjectCards cards={dashboards} owner={false} />}
    </section>
  );
  if (!hasService(user, "review")) {
    if (hasService(user, "booking") && !hasService(user, "projects")) redirect("/bookings");
    if (!hasService(user, "projects")) return (
      <>
        <TopBar brand="Lasting Media" />
        <div className="content"><div className="page">
          <h1>Welcome{user.name ? `, ${user.name}` : ""}</h1>
          <p className="badge">Your account is set up. There is nothing switched on for you yet; your Lasting Media contact will add it here.</p>
        </div></div>
      </>
    );
    return (
      <>
        <TopBar brand="Lasting Media" />
        <div className="content"><div className="page">
          <h1>Welcome{user.name ? `, ${user.name}` : ""}</h1>
          {projectsSection("Your projects", "Your projects will show up here as they're set up.")}
        </div></div>
      </>
    );
  }
  const sp = await searchParams;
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
          {!user.owner && hasService(user, "projects") && projectsSection("Your projects", "Your projects will show up here as they're set up.")}
          {user.owner && <ThumbBackfill images={pendingImageThumbs()} pdfs={pendingPdfThumbs()} />}
          <ProjectsView projects={projects} clients={listClients(user).map((c) => ({ id: c.id, name: c.name, internal: c.internal, archived: c.archived, projects: c.projects, people: c.people, logoUrl: c.logoUrl, clientType: c.clientType, services: clientServices(c.id).map((k) => SERVICES.find((s) => s.key === k)!.label), updatedAt: c.updatedAt, updated: timeAgo(c.updatedAt, now) }))} filter={filter} sort={sort} view={view} owner={user.owner} workspace={workspaceName()} />
        </div>
      </div>
    </>
  );
}
