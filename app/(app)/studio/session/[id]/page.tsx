import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import CloseoutView from "@/components/closeout-view";
import TopBar from "@/components/topbar";
import { currentUser } from "@/lib/auth";
import { canCloseOut, studioRole } from "@/lib/studio/access";
import { getBookingView, loadBooking } from "@/lib/studio/bookings";
import { chargesFor, describe } from "@/lib/studio/charges";
import { listAddons, overtimeHoursAlreadyCharged } from "@/lib/studio/closeout";
import { getStudioSettings } from "@/lib/studio/setup";

export const dynamic = "force-dynamic";

// One session: who it's for, what's been charged, and the close-out form (overtime, add-ons, a custom line).
export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/studio/session/${id}`)}`);
  if (!studioRole(user)) redirect("/");
  const b = loadBooking(Number(id));
  if (!b || !canCloseOut(user, b)) notFound(); // not yours looks the same as not existing
  const v = getBookingView(b.id)!, s = getStudioSettings();
  const reason = b.status !== "confirmed" ? "This booking isn't active, so it can't be charged." : !b.stripe_customer_id ? "No card on file for this booking (booked by phone or walk-in), so extras can't be charged here. Send the client a Stripe payment link instead." : "";
  return (
    <>
      <TopBar><Link href={`/studio/today?date=${b.start_at.slice(0, 10)}`}>Sessions</Link><span className="sep">/</span><span className="cur">{b.client_name}</span></TopBar>
      <div className="content"><div className="page">
        <CloseoutView
          id={b.id} booking={{ clientName: v.clientName, roomName: v.roomName, startAt: v.startAt, endAt: v.endAt, engineerName: v.engineerName, showTitle: v.showTitle, attendeeCount: v.attendeeCount, notes: b.notes, paymentFlag: v.paymentFlag }}
          charges={chargesFor(b.id).map((c) => ({ id: c.id, type: c.charge_type, description: describe(c), amountCents: c.amount_cents, status: c.status, createdBy: c.created_by }))}
          addons={listAddons(true)} overtime={{ rateCents: s.overtimeRateCents, thresholdMinutes: s.overtimeThresholdMinutes, alreadyHours: overtimeHoursAlreadyCharged(b.id) }}
          blocked={reason} sanityCents={s.closeoutSanityCents} />
      </div></div>
    </>
  );
}
