import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import TopBar from "@/components/topbar";
import { currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { devMailTable } from "@/lib/mail";

export const dynamic = "force-dynamic";

// DEVELOPMENT ONLY. With no mail server configured the app does not send email; it keeps each message here so a tester can read it
// (and click its links) without watching the server's terminal. Not available in production or when SMTP_URL is set.
type Row = { id: number; to_addr: string; subject: string; body: string; extra: string | null; created_at: number };

// turns bare http(s) links in the text into clickable ones (nothing else in the text is treated as markup)
function withLinks(text: string) {
  return text.split(/(https?:\/\/[^\s<>"]+)/g).map((part, i) => (/^https?:\/\//.test(part) ? <a key={i} href={part} target="_blank" rel="noreferrer">{part}</a> : part));
}

export default async function DevMailPage() {
  if (process.env.NODE_ENV === "production" || process.env.SMTP_URL) notFound();
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/dev/mail")}`);
  if (!user.admin) redirect("/");
  devMailTable();
  const rows = db.prepare("SELECT id, to_addr, subject, body, extra, created_at FROM dev_mail ORDER BY id DESC LIMIT 100").all() as Row[];
  return (
    <>
      <TopBar><Link href="/studio">Studio</Link><span className="sep">/</span><span className="cur">Test emails</span></TopBar>
      <div className="content"><div className="page">
        <div className="client-head"><div><h1>Test emails</h1><p className="badge" style={{ margin: "4px 0 0" }}>This copy of the app does not send email. Every message it would have sent appears here, newest first. Reload the page to see new ones.</p></div></div>
        {rows.length === 0 && <p className="badge">No emails yet. Book a session or take an action that sends one.</p>}
        <div style={{ display: "grid", gap: 8, maxWidth: 860 }}>
          {rows.map((r) => (
            <details key={r.id} className="vrow" style={{ display: "block", padding: 14 }} open={r.id === rows[0].id}>
              <summary style={{ cursor: "pointer" }}>
                <strong>{r.subject}</strong>
                <span className="badge"> to {r.to_addr}, {new Date(r.created_at).toLocaleString()}</span>
              </summary>
              {r.extra && <p className="badge" style={{ whiteSpace: "pre-wrap", margin: "8px 0 0" }}>{r.extra}</p>}
              <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", marginTop: 10, fontSize: 14 }}>{withLinks(r.body)}</div>
            </details>
          ))}
        </div>
      </div></div>
    </>
  );
}
