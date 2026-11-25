import Link from "next/link";
import { Icon } from "@/components/icons";

// A project, file or page that doesn't exist, was deleted, or isn't shared with this person. The message is the
// same for all three on purpose: it never reveals whether something exists.
export default function NotFound() {
  return (
    <div className="content"><div className="errpage">
      <span className="erricon"><Icon name="search" size={30} /></span>
      <h1>We couldn&apos;t find that</h1>
      <p>It may have been moved or deleted, or it may not be shared with you. If you followed a link from an email, check that you&apos;re signed in with the address the invitation was sent to.</p>
      <div className="row" style={{ justifyContent: "center", gap: 10 }}>
        <Link href="/" className="button-link primary">Back to your projects</Link>
        <Link href="/help" className="button-link">How reviewing works</Link>
      </div>
    </div></div>
  );
}
