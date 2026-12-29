import { notFound, redirect } from "next/navigation";
import TopBar from "@/components/topbar";
import ManageBooking from "@/components/manage-booking";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { bookingsForCustomer } from "@/lib/studio/checkout";
import { manageView } from "@/lib/studio/manage";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" as const };

// One of the customer's own bookings, inside the portal: the same manage view as the private link, but only for a booking that belongs to them.
export default async function MyBooking({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/bookings/${token}`)}`);
  if (user.owner) redirect("/studio");
  const ids = bookingsForCustomer(user.email).map((b) => b.id);
  const owned = ids.length ? db.prepare(`SELECT id FROM studio_bookings WHERE manage_token = ? AND id IN (${ids.map(() => "?").join(",")})`).get(token, ...ids) : undefined;
  const view = owned ? manageView(token) : null;
  if (!view) notFound();
  return (
    <>
      <TopBar brand="Lasting Media" />
      <div className="content"><div className="page">
        <div className="client-head"><h1>Your booking</h1></div>
        <div style={{ maxWidth: 640 }}>
          <ManageBooking token={token} view={view} />
        </div>
      </div></div>
    </>
  );
}
