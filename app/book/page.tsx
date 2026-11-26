import BookingFlow from "@/components/booking-flow";

export const dynamic = "force-dynamic";
export const metadata = { title: "Book a session" };

// The public booking page: no sign-in. Paying creates the customer's portal account.
export default function BookPage() {
  return (
    <main style={{ minHeight: "100vh", display: "flex", justifyContent: "center", padding: "32px 16px 80px" }}>
      <div style={{ width: "100%", maxWidth: 640 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/lasting-media-sm.png" alt="Lasting Media" style={{ height: 28, marginBottom: 20 }} />
        <BookingFlow />
      </div>
    </main>
  );
}
