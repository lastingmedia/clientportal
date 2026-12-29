import Link from "next/link";
import { redirect } from "next/navigation";
import TopBar from "@/components/topbar";
import { currentUser } from "@/lib/auth";
import { bookingsForCustomer } from "@/lib/studio/checkout";
import { dollars } from "@/lib/studio/pricing";
import { nowLocal } from "@/lib/studio/time";
import { db } from "@/lib/db";
import SessionCalendar from "@/components/session-calendar";
import BookingRow from "@/components/booking-row";
import { manageView } from "@/lib/studio/manage";

export const dynamic = "force-dynamic";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const clock = (s: string) => { const h = Number(s.slice(11, 13)); return `${h % 12 || 12}:${s.slice(14, 16)} ${h < 12 ? "AM" : "PM"}`; };
const day = (s: string) => `${MONTHS[Number(s.slice(5, 7)) - 1]} ${Number(s.slice(8, 10))}, ${s.slice(0, 4)}`;

// A studio customer's own bookings. (Changing or cancelling them online comes with the manage-booking page in a later phase.)
export default async function MyBookings() {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/bookings")}`);
  if (user.owner) redirect("/studio");
  const all = bookingsForCustomer(user.email), now = nowLocal();
  // the private link for each online booking (a bearer credential: only ever shown to the person it belongs to)
  const rows = (all.length ? db.prepare(`SELECT id, manage_token FROM studio_bookings WHERE id IN (${all.map(() => "?").join(",")})`).all(...all.map((b) => b.id)) : []) as { id: number; manage_token: string }[];
  const links = new Map(rows.map((r) => [r.id, r.manage_token]));
  const upcoming = all.filter((b) => b.status === "confirmed" && b.endAt >= now).reverse();
  const past = all.filter((b) => !upcoming.includes(b));
  // the month view: every confirmed session, with the local time it starts
  const calSessions = all.filter((b) => b.status === "confirmed").map((b) => ({ id: b.id, day: b.startAt.slice(0, 10), time: clock(b.startAt), room: b.roomName }));
  const todayStr = nowLocal().slice(0, 10);
  // every booking uses the shared row, the same as the team's studio page
  const row = (b: (typeof all)[number]) => {
    const token = links.get(b.id) ?? ""; // every booking has a private link
    const view = manageView(token);
    if (!view) return null;
    return (
      <BookingRow key={b.id} mode="client" token={token} view={view}
        startAt={b.startAt} endAt={b.endAt} roomName={b.roomName} clientName={b.clientName} status={b.status}
        statusLabel={b.status === "confirmed" ? "Confirmed" : "Cancelled"} statusCls={b.status === "confirmed" ? "s-approved" : "s-on_hold"}
        priceLabel={b.status === "cancelled" ? (b.refundedCents ? `Refunded ${dollars(b.refundedCents)}` : undefined) : `Total ${dollars(b.amountDueCents)}, paid ${dollars(b.paidCents ?? 0)}`}
        flagLabel={b.paymentFlag ? "Payment needed" : undefined}
        extra={b.status === "confirmed" ? <a href={`/api/booking/${token}/ics`} className="btn-like">Add to calendar</a> : undefined} />
    );
  };
  return (
    <>
      <TopBar brand="Lasting Media" />
      <div className="content"><div className="page">
        <div className="client-head"><h1>Studio bookings</h1><span className="spacer" /><Link href="/book" className="btn-like primary">Book a session</Link></div>
        {calSessions.length > 0 && <SessionCalendar sessions={calSessions} today={todayStr} />}
        <section className="csec home-panel" style={{ maxWidth: "none" }}><div className="csec-head"><h2 className="csec-name">Upcoming</h2></div>
          <div style={{ display: "grid", gap: 6 }}>{upcoming.length === 0 ? <p className="badge" style={{ margin: 0 }}>Nothing booked yet.</p> : upcoming.map(row)}</div></section>
        {past.length > 0 && <section className="csec home-panel" style={{ maxWidth: "none" }}><div className="csec-head"><h2 className="csec-name">Past and cancelled</h2></div><div style={{ display: "grid", gap: 6 }}>{past.map(row)}</div></section>}
      </div></div>
    </>
  );
}
