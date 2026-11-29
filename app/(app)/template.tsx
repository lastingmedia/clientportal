import { headers } from "next/headers";
import { currentUser } from "@/lib/auth";
import { onboardingPending } from "@/lib/onboarding";
import OnboardingGate from "@/components/onboarding-gate";

// A template runs again on every page change inside the app, unlike the layout, which stays put while you move between pages.
// So a client with setup steps still to finish is sent to Getting started on any page, not just on a fresh load.
// The team, and the setup pages themselves (Getting started, Settings, Help), stay open.
export default async function AppTemplate({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (user && !user.owner) {
    const where = (await headers()).get("x-pathname") ?? "";
    const open = ["/onboarding", "/settings", "/help"].some((p) => where === p || where.startsWith(`${p}/`));
    if (!open && onboardingPending(user) > 0) return <OnboardingGate to="/onboarding" />;
  }
  return <>{children}</>;
}
