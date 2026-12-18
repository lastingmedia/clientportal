import { featureOn } from "@/lib/features";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { FREQUENCIES, FREQUENCY_LABEL, getFrequency } from "@/lib/notify";
import { accountFor } from "@/lib/auth";
import { db } from "@/lib/db";
import SettingsForm from "./form";
import PasswordForm from "./password-form";
import ProfileForm from "./profile-form";
import TwoFactor from "./two-factor";
import OnboardingView from "@/components/onboarding-view";
import { clientsOfPerson } from "@/lib/clients";
import { onboardingFor } from "@/lib/onboarding";

export const dynamic = "force-dynamic";

export default async function Settings() {
  const user = await currentUser();
  if (!user) redirect("/login?next=%2Fsettings");
  return (
    <div style={{ maxWidth: 560 }}>
      <h1 style={{ marginBottom: 14 }}>Profile</h1>
      <ProfileForm email={user.email} name={user.name ?? ""} phone={(db.prepare("SELECT phone FROM users WHERE email = ?").get(user.email) as { phone: string | null } | undefined)?.phone ?? ""} avatarUrl={user.avatarUrl ?? null} />
      {!user.owner && (() => {
        // a client's own company details: the same answers as their onboarding, editable at any time
        const lists = clientsOfPerson(user.email).map((c) => ({ ...c, ob: onboardingFor(c.id) })).filter((c) => c.ob.total > 0);
        if (lists.length === 0 || !featureOn("onboarding")) return null;
        return (
          <>
            <h1 style={{ margin: "34px 0 8px" }}>Your company</h1>
            <p className="badge" style={{ marginBottom: 14 }}>Update any of your details here at any time. Changes are saved for our team straight away.</p>
            {lists.map((c) => (
              <div key={c.id} style={{ marginBottom: 18 }}>
                {lists.length > 1 && <h2 className="csec-name" style={{ margin: "0 0 10px" }}>{c.name}</h2>}
                <OnboardingView clientId={c.id} steps={c.ob.steps} admin={false} />
              </div>
            ))}
          </>
        );
      })()}
      <h1 style={{ margin: "34px 0 8px" }}>Notifications</h1>
      <p className="badge" style={{ marginBottom: 18 }}>Emails go to {user.email} about new comments, replies, status changes and new versions on assets you can access. Your own actions never notify you.</p>
      <SettingsForm initial={getFrequency(user.email)} options={FREQUENCIES.map((value) => ({ value, label: FREQUENCY_LABEL[value] }))} />
      <h1 style={{ margin: "34px 0 8px" }}>Password</h1>
      <p className="badge" style={{ marginBottom: 14 }}>Signed in as {user.email}.</p>
      <PasswordForm hasPassword={!!accountFor(user.email)?.password_hash} />
      <h1 style={{ margin: "34px 0 8px" }}>Two-factor sign-in</h1>
      <TwoFactor enabled={!!user.twoFactor} />
    </div>
  );
}
