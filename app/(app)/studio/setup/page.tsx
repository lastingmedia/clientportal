import Link from "next/link";
import { redirect } from "next/navigation";
import StudioSetupView from "@/components/studio-setup-view";
import TopBar from "@/components/topbar";
import { currentUser } from "@/lib/auth";
import { listAddons } from "@/lib/studio/closeout";
import { getStudioSettings, listBlackouts, listEngineers, listRooms } from "@/lib/studio/setup";
import { studioTz } from "@/lib/studio/time";
import * as stripe from "@/lib/studio/stripe";
import { baseUrl } from "@/lib/notify";

export const dynamic = "force-dynamic";

export default async function StudioSetupPage() {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/studio/setup")}`);
  if (!user.admin) redirect("/");
  return (
    <>
      <TopBar><Link href="/studio">Studio</Link><span className="sep">/</span><span className="cur">Setup</span></TopBar>
      <div className="content"><div className="page">
        <StudioSetupView rooms={listRooms()} engineers={listEngineers()} blackouts={listBlackouts()} settings={getStudioSettings()} addons={listAddons(false)} timezone={studioTz()}
          stripe={{ configured: stripe.isConfigured(), publishable: stripe.isPublishableConfigured(), testMode: stripe.isTestMode(), webhookSecret: stripe.hasWebhookSecret(), webhookUrl: `${baseUrl() ?? "https://your-site"}/api/stripe/webhook` }} />
      </div></div>
    </>
  );
}
