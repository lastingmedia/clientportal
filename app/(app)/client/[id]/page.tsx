import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import ClientView from "@/components/client-view";
import TopBar from "@/components/topbar";
import { currentUser } from "@/lib/auth";
import { clientMembers, getClient, listClients } from "@/lib/clients";
import { timeAgo } from "@/lib/format";
import { listProjects } from "@/lib/projects";
import { VISIBLE_SERVICES, clientServices } from "@/lib/services";
import { onboardingFor } from "@/lib/onboarding";
import { bookingsForClient } from "@/lib/studio/checkout";

export const dynamic = "force-dynamic";

export default async function ClientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/client/${id}`)}`);
  if (!user.owner) notFound(); // the client's own people just see their projects on the home page
  const client = getClient(user, id);
  if (!client) notFound();
  const enabled = clientServices(id);
  const sp = await searchParams;
  const archived = sp.show === "archived";
  const now = Date.now();
  const projects = listProjects(user, { clientId: id, filter: archived ? "all" : "active", sort: "name" }).map((p) => ({ ...p, updated: timeAgo(p.updatedAt, now) }));
  return (
    <>
      <TopBar><Link href="/">All Clients</Link><span className="sep">/</span><span className="cur">{client.name}</span></TopBar>
      <div className="content"><div className="page">
        <ClientView mode="overview" bookings={user.admin ? bookingsForClient(id) : []} client={client} onboarding={onboardingFor(id)} services={VISIBLE_SERVICES.map((s) => ({ ...s, on: enabled.includes(s.key) }))} members={clientMembers(id)} projects={projects} others={listClients(user).map((c) => ({ id: c.id, name: c.name, internal: c.internal, people: c.people }))} />
      </div></div>
    </>
  );
}
