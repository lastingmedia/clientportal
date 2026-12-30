import { redirect } from "next/navigation";
import TopBar from "@/components/topbar";
import ReportsView from "@/components/reports-view";
import { currentUser } from "@/lib/auth";
import { providesSocialMedia } from "@/lib/clients";
import { reportClients } from "@/lib/reports/access";
import { figures, isConnected, listOptions, reportsConfigured, targetsFor } from "@/lib/reports/google";
import { isSampleClient, mappedProfiles, snapshotsFor, totalsOf } from "@/lib/reports/vista";

export const dynamic = "force-dynamic";
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/reports")}`);
  const sp = await searchParams;
  const clients = reportClients(user);
  if (clients.length === 0) {
    return (<><TopBar brand="Lasting Media" /><div className="content"><div className="page"><h1>Reports</h1><p className="badge">Reports aren&apos;t switched on for you yet.</p></div></div></>);
  }
  const selected = clients.find((c) => c.id === one(sp.client)) ?? clients[0];
  const connected = isConnected(selected.id);
  const targets = targetsFor(selected.id);
  const chosen = !!targets.youtube;
  const options = connected && !targets.youtube ? await listOptions(selected.id) : null;
  const data = connected && chosen ? await figures(selected.id) : null;
  const snaps = snapshotsFor(selected.id, 2);
  // Social media figures and the Vista profile IDs show only for clients we manage social media for.
  const managed = providesSocialMedia(selected.id);
  const vista = {
    managed, mapped: managed ? mappedProfiles(selected.id) : [], isOwner: user.owner, sample: managed && isSampleClient(selected.id),
    latest: managed && snaps[0] ? { weekStart: snaps[0].weekStart, weekEnd: snaps[0].weekEnd, takenAt: snaps[0].takenAt, profiles: snaps[0].profiles, totals: totalsOf(snaps[0].profiles) } : null,
    previousProfiles: managed ? (snaps[1]?.profiles ?? []) : [],
  };
  return (
    <>
      <TopBar brand="Lasting Media" />
      <ReportsView clients={clients} selected={selected.id} configured={reportsConfigured()} connected={connected} targets={targets} options={options}
        figures={data} notice={one(sp.reports) ?? null} message={one(sp.msg) ?? null} vista={vista} clientId={selected.id} />
    </>
  );
}
