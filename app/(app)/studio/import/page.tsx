import Link from "next/link";
import { redirect } from "next/navigation";
import StudioImportView from "@/components/studio-import-view";
import TopBar from "@/components/topbar";
import { currentUser } from "@/lib/auth";
import { importedAt, studioPaused } from "@/lib/studio/live";
import { studioTz } from "@/lib/studio/time";

export const dynamic = "force-dynamic";

export default async function StudioImportPage() {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/studio/import")}`);
  if (!user.admin) redirect("/");
  return (
    <>
      <TopBar><Link href="/studio">Studio</Link><span className="sep">/</span><span className="cur">Import</span></TopBar>
      <div className="content"><div className="page">
        <StudioImportView paused={studioPaused()} importedAt={importedAt()} timezone={studioTz()} />
      </div></div>
    </>
  );
}
