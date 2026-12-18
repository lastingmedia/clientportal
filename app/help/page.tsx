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
        <Link href={user ? "/" : "/login"} className="linkbtn">{user ? "← Back to your projects" : "← Sign in"}</Link>
      </header>
      <h1>Help</h1>
      <p className="lead">A quick guide to the Lasting Media Client Portal: reviewing files, bookings, reports and settings. It takes a few minutes to read, and you can come back to it any time.</p>

      <h2 className="help-part">Reviewing files</h2>

      <Step n={1} title="Signing in">
        <p>You&apos;ll get an email invitation. Click the link in it and choose a password, which also signs you in. After that, sign in with your email address and that password.</p>
        <p>Forgot it? On the sign-in page choose <b>Forgot password</b> and we&apos;ll email you a link to pick a new one.</p>
      </Step>

      <Step n={2} title="Finding your files">
        <p>Your home page lists your projects, and new ones appear there automatically as we add them. Open a project to see its folders and files, then click a file to open it. You only ever see your own projects.</p>
      </Step>

      <Step n={3} title="Leaving feedback">
        <ul>
          <li><b>Click on the image</b> to drop a numbered pin right where you want something changed, then type your comment.</li>
          <li>Use the toolbar above the image to switch to a <b>Box</b> (drag to outline an area), an <b>Arrow</b>, or <b>Draw</b> to circle things freehand.</li>
          <li>On a PDF, click on the page. Your comment is tied to that spot on that page.</li>
          <li><b>Zoom in</b> to check small details: hold Ctrl (or ⌘) and scroll, or use the + and − buttons. Hold the <b>Space</b> bar and drag to move around.</li>
          <li>Type <b>@</b> to tag someone so they&apos;re notified. Use the paperclip to attach a file or screenshot.</li>
          <li><b>Reply</b> to a comment by selecting it. When something has been fixed, press <b>Resolve</b>.</li>
        </ul>
      </Step>

      <Step n={4} title="Approving">
        <p>Each file has a status: <b>Needs review</b>, <b>Changes requested</b> or <b>Approved</b>. Change it from the status menu on the file&apos;s card, or in the <b>Fields</b> tab when the file is open. If we&apos;ve asked you to approve something, you&apos;ll see <b>Awaiting you</b> on it, and we&apos;re notified as soon as you decide.</p>
      </Step>

      <Step n={5} title="Comparing versions">
        <p>When a new version of a file is uploaded, you&apos;re notified. Open the file and use <b>Side by side</b> or <b>Overlay</b> above the image to see exactly what changed from the previous version, with each version&apos;s comments shown on it.</p>
      </Step>

      <Step n={6} title="Notifications">
        <p>The <b>bell</b> at the top of the left menu shows what&apos;s new, with a red dot when there&apos;s something unread. We also email you, in batches so your inbox isn&apos;t flooded. Choose how often (or turn emails off) in <b>Settings</b>.</p>
      </Step>

      <Step n={7} title="Downloading">
        <p>If downloads are allowed for a file, you&apos;ll see a <b>Download</b> button when it&apos;s open, and on the project page for a whole folder. You can also export all the comments as a spreadsheet or an annotated PDF.</p>
      </Step>

      <h2 className="help-part">Around the portal</h2>

      <Step n={8} title="Your home page">
        <p>The home page shows what needs you first under <b>Needs your attention</b>: files waiting for your approval (you can approve one straight from there with the <b>Approve</b> button), and any setup steps still open. Below that you&apos;ll see what changed since your last visit, your team, and your reports at a glance.</p>
      </Step>

      <Step n={9} title="Studio bookings">
        <p>Your confirmed sessions are listed under <b>Studio bookings</b>, with a calendar at the top to see the month at a glance. Tap a session for its details, or choose <b>Add to calendar</b> to save it to your calendar app. <b>Manage</b> lets you reschedule or cancel a booking.</p>
      </Step>

      <Step n={10} title="Reports">
        <p>If your plan includes reports, <b>Reports</b> shows results from your connected Google Analytics, YouTube and social accounts. Numbers refresh about every six hours. If something is missing, ask your Lasting Media contact to check the connection.</p>
      </Step>

      <Step n={11} title="Getting started and your company">
        <p>If there are onboarding steps left, they appear under <b>Getting started</b> in your account menu. Once they&apos;re done, you can still edit your answers any time in <b>Settings</b>, under <b>Your company</b>.</p>
      </Step>

      <p className="help-foot">Stuck, or something not working?{mail ? <> Email us at <a href={`mailto:${mail}`}>{mail}</a>.</> : " Get in touch with us."}</p>
    </div>
  );
}
