import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import StudioSetupView from "@/components/studio-setup-view";
import { currentUser } from "@/lib/auth";
import { listAddons } from "@/lib/studio/closeout";
import { getStudioDetails, getStudioSettings, listBlackouts, listRooms } from "@/lib/studio/setup";
import { studioTz } from "@/lib/studio/time";
import { paymentStatus } from "@/lib/studio/stripe";
import { baseUrl } from "@/lib/notify";
import { readLooks, imageUrl } from "@/lib/studio/looks";
import { readiness } from "@/lib/studio/readiness";

export const dynamic = "force-dynamic";

// Studio settings live with the rest of the portal's settings (same left menu, same frame). Admins only.
export default async function StudioSettings({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/settings/studio")}`);
  if (!user.admin) notFound();
  const g = (await searchParams).google;
  return (
    <>
      <div style={{ maxWidth: 880 }}>
        {!process.env.SMTP_URL && process.env.NODE_ENV !== "production" && <p className="badge" style={{ margin: "0 0 10px" }}>Email is off in this copy. <Link href="/dev/mail">Read the emails it would have sent</Link>.</p>}
        <p className="badge" style={{ margin: "0 0 10px" }}>Moving from the old WordPress plugin? <Link href="/studio/import">Import its data</Link>.</p>
        <StudioSetupView rooms={listRooms()} blackouts={listBlackouts()} settings={{ ...getStudioSettings(), ...getStudioDetails() }} addons={listAddons(false)} googleNotice={typeof g === "string" ? g : ""} timezone={studioTz()} readiness={readiness()} looks={readLooks().map((l, slot) => ({ slot, label: l.label, imageUrl: l.image ? imageUrl(slot, l.image) : null }))}
          stripe={{ ...paymentStatus(), webhookUrl: `${baseUrl() ?? "https://your-site"}/api/stripe/webhook` }} />
      </div>
    </>
  );
}
