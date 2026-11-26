import Link from "next/link";
import { redirect } from "next/navigation";
import StudioSetupView from "@/components/studio-setup-view";
import TopBar from "@/components/topbar";
import { currentUser } from "@/lib/auth";
import { getStudioSettings, listBlackouts, listEngineers, listRooms } from "@/lib/studio/setup";
import { studioTz } from "@/lib/studio/time";

export const dynamic = "force-dynamic";

export default async function StudioSetupPage() {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/studio/setup")}`);
  if (!user.owner) redirect("/");
  return (
    <>
      <TopBar><Link href="/studio">Studio</Link><span className="sep">/</span><span className="cur">Setup</span></TopBar>
      <div className="content"><div className="page">
        <StudioSetupView rooms={listRooms()} engineers={listEngineers()} blackouts={listBlackouts()} settings={getStudioSettings()} timezone={studioTz()} />
      </div></div>
    </>
  );
}
