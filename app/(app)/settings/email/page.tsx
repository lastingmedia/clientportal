import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { getSetting } from "@/lib/settings";
import EmailPanel from "./panel";

export const dynamic = "force-dynamic";

// Never shows the SMTP password: only the host and sender.
function smtpHost(): string | null {
  const u = process.env.SMTP_URL;
  if (!u) return null;
  try { const x = new URL(u); return `${x.hostname}${x.port ? `:${x.port}` : ""}`; } catch { return "(invalid SMTP_URL)"; }
}

export default async function Email() {
  const user = await currentUser();
  if (!user) redirect("/login?next=%2Fsettings%2Femail");
  if (!user.admin) notFound();
  return (
    <div style={{ maxWidth: 560 }}>
      <h1 style={{ marginBottom: 8 }}>Email</h1>
      <p className="badge" style={{ marginBottom: 18 }}>Invitations, password resets and notification digests are sent from here. These are set on the server (<code>SMTP_URL</code>, <code>MAIL_FROM</code>, <code>APP_URL</code>), not in this page.</p>
      <dl className="kv">
        <dt>Mail server</dt><dd>{smtpHost() ?? <span className="err">Not configured. Emails are only printed to the server console.</span>}</dd>
        <dt>Sent from</dt><dd>{(() => { const b = process.env.MAIL_FROM ?? "Lasting Media Client Portal <no-reply@localhost>"; const site = getSetting("workspace_name"); return site ? `${site} <${/<([^>]+)>/.exec(b)?.[1] ?? b}> (name from the Site setting)` : b; })()}</dd>
        <dt>Links in emails point to</dt><dd>{process.env.APP_URL ?? <span className="err">APP_URL is not set</span>}</dd>
      </dl>
      <EmailPanel to={user.email} />
    </div>
  );
}
