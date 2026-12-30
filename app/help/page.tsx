import Link from "next/link";
import { currentUser } from "@/lib/auth";

export const metadata = { title: "Help" };
export const dynamic = "force-dynamic";

// The address people can write to: the sender address of the outgoing mail.
const contact = () => { const m = /<([^>]+)>/.exec(process.env.MAIL_FROM ?? ""); return m?.[1] ?? (process.env.MAIL_FROM || ""); };

const Step = ({ n, title, children }: { n: number; title: string; children: React.ReactNode }) => (
  <section className="help-step"><span className="help-n" aria-hidden>{n}</span><div><h2>{title}</h2>{children}</div></section>
);

export default async function Help() {
  const user = await currentUser();
  const mail = contact();
  return (
    <div className="helpdoc">
      <header>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/lasting-media-sm.png" alt="Lasting Media" className="help-logo" />
        <Link href={user ? "/" : "/login"} className="linkbtn">{user ? "← Back to home" : "← Sign in"}</Link>
      </header>
      <h1>Help</h1>
      <p className="lead">A quick guide to the Lasting Media Client Portal: messages, bookings, reports and settings. It takes a few minutes to read, and you can come back to it any time.</p>

      <Step n={1} title="Signing in">
        <p>You&apos;ll get an email invitation. Click the link in it and choose a password, which also signs you in. After that, sign in with your email address and that password.</p>
        <p>Forgot it? On the sign-in page choose <b>Forgot password</b> and we&apos;ll email you a link to pick a new one.</p>
      </Step>

      <Step n={2} title="Your home page">
        <p>The home page shows your upcoming sessions and how to reach us.</p>
      </Step>

      <Step n={3} title="Messages">
        <p>Messages is in the menu on the left. Each conversation keeps one topic together, and General is always there. Start a new conversation for a separate topic, and use Search to find something you wrote earlier.</p>
        <p>When the team replies, we email you a link. The message itself is only shown after you sign in.</p>
      </Step>

      <Step n={4} title="Studio bookings">
        <p>Your sessions are listed under <b>Studio bookings</b>, with a calendar at the top to see the month at a glance. Tap a session for its details, or choose <b>Add to calendar</b> to save it to your calendar app. <b>Manage</b> lets you reschedule or cancel a booking.</p>
      </Step>

      <Step n={5} title="Your profile">
        <p>Update your name, phone number and company details any time in <b>Settings</b>. Changes are saved for our team straight away.</p>
      </Step>

      <Step n={6} title="Notifications">
        <p>The <b>bell</b> at the top of the left menu shows what&apos;s new, with a red dot when there&apos;s something unread. We also email you about your bookings. Choose how often (or turn emails off) in <b>Settings</b>.</p>
      </Step>

      <p className="help-foot">Stuck, or something not working?{mail ? <> Email us at <a href={`mailto:${mail}`}>{mail}</a>.</> : " Get in touch with us."}</p>
    </div>
  );
}
