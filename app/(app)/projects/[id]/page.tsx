import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import DashboardView from "@/components/dashboard-view";
import TopBar from "@/components/topbar";
import { currentUser } from "@/lib/auth";
import { dashboardFor } from "@/lib/dashboard";
import { chatFor } from "@/lib/messages";
import { officeHoursText } from "@/lib/office-hours";

export const dynamic = "force-dynamic";

export default async function ProjectDashboardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/projects/${id}`)}`);
  const d = dashboardFor(user, id);
  if (!d) notFound(); // unknown, hidden and "not yours" look the same
  return (
    <>
      <TopBar>
        <Link href="/projects">Projects</Link><span className="sep">/</span>
        {user.owner && d.client && d.clientId && <><Link href={`/client/${d.clientId}`}>{d.client}</Link><span className="sep">/</span></>}
        <span className="cur">{d.name}</span>
      </TopBar>
      <div className="content"><div className="page">
        <DashboardView
          project={{ id: d.id, name: d.name, client: d.client, stage: d.stage, startDate: d.startDate, dueDate: d.dueDate, total: d.total, approved: d.approved, reviewHref: d.reviewHref }}
          deliverables={d.deliverables} updates={d.updates} admin={user.owner}
          chat={d.clientId ? { clientId: d.clientId, ...chatFor(d.clientId, user.email), hours: officeHoursText() } : null} />
      </div></div>
    </>
  );
}
