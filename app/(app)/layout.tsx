import Rail from "@/components/rail";
import Link from "next/link";
import { currentUser } from "@/lib/auth";
import { requireTeam2fa } from "@/lib/settings";
import { userServices } from "@/lib/services";
import { onboardingPending } from "@/lib/onboarding";
import { studioRole } from "@/lib/studio/access";
import { checkHeartbeat } from "@/lib/studio/heartbeat";
import { studioPaused } from "@/lib/studio/live";

// Everything behind sign-in shares this frame: the navigation rail on the left, the page on the right.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  // each page redirects itself (keeping its own address as the post-login destination), so just render through
  if (!user) return <>{children}</>;
  const pending = onboardingPending(user);
  const jobs = user.admin ? checkHeartbeat() : null; // also emails the team once if the scheduled jobs have stopped
  return (
    <div className="app">
      <Rail email={user.email} owner={user.owner} role={user.admin ? "Admin" : user.owner ? "Team member" : "Client"} initial={(user.email[0] ?? "?").toUpperCase()} avatarUrl={user.avatarUrl} services={userServices(user)} studio={studioRole(user)} />
      <div className="main">
        {user.owner && !user.twoFactor && requireTeam2fa() && <div className="banner">Your team asks everyone to use two-factor sign-in. <Link href="/settings">Set it up in Settings</Link></div>}
        {jobs && <div className="banner" style={{ background: "rgba(229,72,77,0.16)" }}>Studio scheduled jobs have not run for {Math.round(jobs.silentMs / 3600_000)} hours, so reminders and balance charges are not going out. <Link href="/studio/setup">Details</Link></div>}
        {user.admin && studioPaused() && <div className="banner">Studio booking is paused: data was imported and nothing is being charged, reminded or synced yet. <Link href="/studio/import">Review and go live</Link></div>}
        {pending > 0 && <div className="banner">Finish setting up your account: {pending} {pending === 1 ? "step" : "steps"} left. <Link href="/onboarding">Continue</Link></div>}
        {children}
      </div>
    </div>
  );
}
