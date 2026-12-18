import { featureOn } from "@/lib/features";
import { redirect } from "next/navigation";
import OnboardingView from "@/components/onboarding-view";
import TopBar from "@/components/topbar";
import { currentUser } from "@/lib/auth";
import { clientsOfPerson } from "@/lib/clients";
import { onboardingFor, onboardingPending } from "@/lib/onboarding";

export const dynamic = "force-dynamic";

// A client's own setup checklist. The team sees each client's checklist on the client's page instead.
export default async function OnboardingPage() {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/onboarding")}`);
  if (user.owner || !featureOn("onboarding")) redirect("/");
  const lists = clientsOfPerson(user.email).map((c) => ({ ...c, ob: onboardingFor(c.id) })).filter((c) => c.ob.total > 0);
  return (
    <>
      <TopBar brand="Lasting Media" />
      <div className="content"><div className="page">
        <h1>Getting started</h1>
        {onboardingPending(user) > 0 && <p className="badge" style={{ marginTop: -8 }}>A few short steps help your Lasting Media team get started. You can save your answers and come back at any time.</p>}
        {lists.length === 0 && <p className="badge">There&apos;s nothing to set up right now.</p>}
        {lists.map((c) => (
          <section key={c.id} className="csec">
            <div className="csec-head">
              {lists.length > 1 && <h2 className="csec-name">{c.name}</h2>}
              <span className="badge">{c.ob.done} of {c.ob.total} complete</span>
            </div>
            {c.ob.total > 0 && (
              <div style={{ display: "flex", alignItems: "center", gap: 12, margin: "0 0 16px", maxWidth: 680 }}>
                <div className="bar" role="progressbar" aria-label={`${c.name} setup progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((c.ob.done / c.ob.total) * 100)} style={{ flex: 1 }}>
                  <i style={{ width: `${Math.round((c.ob.done / c.ob.total) * 100)}%` }} />
                </div>
                <span className="badge" style={{ whiteSpace: "nowrap" }}>{Math.round((c.ob.done / c.ob.total) * 100)}%</span>
              </div>
            )}
            <OnboardingView clientId={c.id} steps={c.ob.steps} admin={false} />
          </section>
        ))}
      </div></div>
    </>
  );
}
