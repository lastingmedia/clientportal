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
  if (user.owner) redirect("/");
  const lists = clientsOfPerson(user.email).map((c) => ({ ...c, ob: onboardingFor(c.id) })).filter((c) => c.ob.total > 0);
  return (
    <>
      <TopBar brand="Lasting Media" />
      <div className="content"><div className="page">
        <h1>Getting started</h1>
        {onboardingPending(user) > 0 && <p className="badge" style={{ marginTop: -8 }}>Please finish these steps before you carry on. They take a few minutes.</p>}
        {lists.length === 0 && <p className="badge">There&apos;s nothing to set up right now.</p>}
        {lists.map((c) => (
          <section key={c.id} className="csec">
            <div className="csec-head">
              {lists.length > 1 && <h2 className="csec-name">{c.name}</h2>}
              <span className="badge">{c.ob.done} of {c.ob.total} complete</span>
            </div>
            <OnboardingView clientId={c.id} steps={c.ob.steps} admin={false} />
          </section>
        ))}
      </div></div>
    </>
  );
}
