import { redirect } from "next/navigation";
import StudioView from "@/components/studio-view";
import TopBar from "@/components/topbar";
import { currentUser } from "@/lib/auth";
import { studioRole } from "@/lib/studio/access";
import { db } from "@/lib/db";
import { listBookingsWithPayments } from "@/lib/studio/checkout";
import { isConnected } from "@/lib/studio/google";
import { listEngineers, listRooms } from "@/lib/studio/setup";
import { addDays, studioTz, todayLocal } from "@/lib/studio/time";

export const dynamic = "force-dynamic";

// The studio calendar: the team only (studio customers get their own booking pages in a later phase).
export default async function StudioPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/studio")}`);
  if (!user.admin) redirect(studioRole(user) === "engineer" ? "/studio/today" : "/");
  const sp = await searchParams;
  const closed = sp.closed === "1", past = sp.when === "past", unpaid = sp.when === "unpaid";
  const today = todayLocal();
  // Upcoming: yesterday through 90 days ahead. Past: the last 12 months up to yesterday, newest first (see the view).
  const range = past ? { from: addDays(today, -365), to: addDays(today, -1) } : { from: addDays(today, -1), to: addDays(today, 90) };
  const clients = db.prepare("SELECT id, name FROM clients WHERE internal = 0 AND archived = 0 ORDER BY lower(name)").all() as { id: string; name: string }[];
  return (
    <>
      <TopBar brand="Lasting Media" />
      <div className="content"><div className="page">
        <StudioView rooms={listRooms()} engineers={listEngineers()} clients={clients} showClosed={closed} past={past} unpaid={unpaid} timezone={studioTz()} googleConnected={isConnected()}
          bookings={listBookingsWithPayments(unpaid ? { unpaid: true } : { ...range, includeClosed: closed })} />
      </div></div>
    </>
  );
}
