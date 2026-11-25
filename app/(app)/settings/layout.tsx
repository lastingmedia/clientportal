import { redirect } from "next/navigation";
import TopBar from "@/components/topbar";
import SettingsNav from "@/components/settings-nav";
import { currentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

// Everything under /settings shares this frame: a left menu (only the sections you may use) and the section itself.
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login?next=%2Fsettings");
  return (
    <>
      <TopBar><span className="cur">Settings</span></TopBar>
      <div className="content"><div className="page set-grid">
        <SettingsNav owner={user.owner} admin={!!user.admin} />
        <div className="set-body">{children}</div>
      </div></div>
    </>
  );
}
