import BookingFlow from "@/components/booking-flow";
import TopBar from "@/components/topbar";

export const dynamic = "force-dynamic";
export const metadata = { title: "Book a session" };

// The public booking page: no sign-in. Paying creates the customer's portal account. Inside the app's frame, so it has the same
// top bar, and the left menu when someone is signed in.
export default function BookPage() {
  return (
    <>
      <TopBar brand="Lasting Media" noSearch />
      <div className="content"><div className="page" style={{ maxWidth: "none" }}>
        <section className="csec home-panel" style={{ width: "100%", maxWidth: "none" }}>
          <BookingFlow />
        </section>
      </div></div>
    </>
  );
}
