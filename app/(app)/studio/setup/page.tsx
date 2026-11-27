import Link from "next/link";
import { redirect } from "next/navigation";
import StudioSetupView from "@/components/studio-setup-view";
import TopBar from "@/components/topbar";
import { currentUser } from "@/lib/auth";
import { listAddons } from "@/lib/studio/closeout";
import { getStudioDetails, getStudioSettings, listBlackouts, listEngineers, listRooms } from "@/lib/studio/setup";
import { studioTz } from "@/lib/studio/time";
import * as stripe from "@/lib/studio/stripe";
import { baseUrl } from "@/lib/notify";
import { readLooks, imageUrl } from "@/lib/studio/looks";
import { readiness } from "@/lib/studio/readiness";

export const dynamic = "force-dynamic";

export default async function StudioSetupPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/studio/setup")}`);
  if (!user.admin) redirect("/");
  const g = (await searchParams).google;
  return (
    <>
      <TopBar><Link href="/studio">Studio</Link><span className="sep">/</span><span className="cur">Setup</span></TopBar>
      <div className="content"><div className="page">
        {!process.env.SMTP_URL && process.env.NODE_ENV !== "production" && <p className="badge" style={{ margin: "0 0 10px" }}>Email is off in this copy. <Link href="/dev/mail">Read the emails it would have sent</Link>.</p>}
        <p className="badge" style={{ margin: "0 0 10px" }}>Moving from the old WordPress plugin? <Link href="/studio/import">Import its data</Link>.</p>
        <StudioSetupView rooms={listRooms()} engineers={listEngineers()} blackouts={listBlackouts()} settings={{ ...getStudioSettings(), ...getStudioDetails() }} addons={listAddons(false)} googleNotice={typeof g === "string" ? g : ""} timezone={studioTz()} readiness={readiness()} looks={readLooks().map((l, slot) => ({ slot, label: l.label, imageUrl: l.image ? imageUrl(slot, l.image) : null }))}
          stripe={{ configured: stripe.isConfigured(), publishable: stripe.isPublishableConfigured(), testMode: stripe.isTestMode(), webhookSecret: stripe.hasWebhookSecret(), webhookUrl: `${baseUrl() ?? "https://your-site"}/api/stripe/webhook` }} />
      </div></div>
    </>
  );
}
