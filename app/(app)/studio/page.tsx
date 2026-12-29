import { redirect } from "next/navigation";
import { showsOf } from "@/lib/clients";
import StudioView from "@/components/studio-view";
import TopBar from "@/components/topbar";
import { currentUser } from "@/lib/auth";
import { studioRole } from "@/lib/studio/access";
import { db } from "@/lib/db";
import { listBookingsWithPayments } from "@/lib/studio/checkout";
import { eventsBetween, isConnected } from "@/lib/studio/google";
import { importHandMadeEvents } from "@/lib/studio/import-calendar";
import { listRooms } from "@/lib/studio/setup";
import { addDays, studioTz, todayLocal } from "@/lib/studio/time";

export const dynamic = "force-dynamic";

// The studio calendar: the team only (studio customers get their own booking pages in a later phase).
export default async function StudioPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/studio")}`);
  if (!user.admin) redirect("/");
  const sp = await searchParams;
  const closed = sp.closed === "1", past = sp.when === "past", unpaid = sp.when === "unpaid";
  const today = todayLocal();
  // Upcoming: yesterday through 90 days ahead. Past: the last 12 months up to yesterday, newest first (see the view).
  const range = past ? { from: addDays(today, -365), to: addDays(today, -1) } : { from: addDays(today, -1), to: addDays(today, 90) };
  const clientRows = (db.prepare("SELECT id, name, client_type AS clientType, shows FROM clients WHERE internal = 0 AND archived = 0 ORDER BY lower(name)").all() as { id: string; name: string; clientType: string | null; shows: string | null }[])
    .map((c) => ({ id: c.id, name: c.name, clientType: c.clientType, shows: showsOf(c.shows) }));
  // each client's first contact on file, whose name, email and phone fill the booking form
  const contacts = db.prepare("SELECT cm.client_id AS clientId, cm.email, u.name, u.phone FROM client_members cm LEFT JOIN users u ON u.email = cm.email ORDER BY cm.email").all() as { clientId: string; email: string; name: string | null; phone: string | null }[];
  const firstContact = new Map<string, { name: string; email: string; phone: string }>();
  for (const c of contacts) if (!firstContact.has(c.clientId)) firstContact.set(c.clientId, { name: c.name ?? "", email: c.email, phone: c.phone ?? "" });
  const clients = clientRows.map((c) => ({ ...c, contact: firstContact.get(c.id) ?? null }));
  if (isConnected()) importHandMadeEvents((await eventsBetween(range.from, range.to)).events); // hand-added sessions become bookings
  return (
    <>
      <TopBar brand="Lasting Media" />
      <div className="content"><div className="page">
        <StudioView rooms={listRooms()} clients={clients} showClosed={closed} past={past} unpaid={unpaid} timezone={studioTz()} googleConnected={isConnected()}
          bookings={listBookingsWithPayments(unpaid ? { unpaid: true } : { ...range, includeClosed: closed })} />
      </div></div>
    </>
  );
}
