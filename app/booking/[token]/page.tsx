import { notFound } from "next/navigation";
import ManageBooking from "@/components/manage-booking";
import { manageView } from "@/lib/studio/manage";

export const dynamic = "force-dynamic";
// The private link is the credential: keep it out of search results and out of the Referer header sent to other sites.
export const metadata = { title: "Your booking", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

// A customer's booking, by its private link (from their confirmation email): what they booked, what they paid, add it to a calendar, move it, or cancel it.
export default async function BookingPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const view = manageView(token);
  if (!view) notFound();
  return (
    <main style={{ minHeight: "100vh", display: "flex", justifyContent: "center", padding: "32px 16px 80px" }}>
      <div style={{ width: "100%", maxWidth: 640 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/lasting-media-black.png" alt="Lasting Media" style={{ height: 28, marginBottom: 20 }} />
        <ManageBooking token={token} view={view} />
      </div>
    </main>
  );
}
