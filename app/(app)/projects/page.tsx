import { redirect } from "next/navigation";
import TopBar from "@/components/topbar";
import { currentUser } from "@/lib/auth";
import { listDashboards } from "@/lib/dashboard";
import ProjectCards from "@/components/project-cards";
import { hasService } from "@/lib/services";

export const dynamic = "force-dynamic";

// Every project at a glance: its stage, when it's due, how far along it is and whether something waits on the client.
export default async function ProjectsPage() {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/projects")}`);
  if (!hasService(user, "projects")) redirect("/");
  const cards = listDashboards(user);
  return (
    <>
      <TopBar brand="Lasting Media" />
      <div className="content"><div className="page">
        <h1>Projects</h1>
        {cards.length === 0 && <p className="badge">{user.owner ? "No client projects yet. Projects you create under a client show up here." : "Your projects will show up here."}</p>}
        <ProjectCards cards={cards} owner={user.owner} />
      </div></div>
    </>
  );
}
