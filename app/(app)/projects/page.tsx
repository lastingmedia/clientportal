import Link from "next/link";
import { redirect } from "next/navigation";
import TopBar from "@/components/topbar";
import { currentUser } from "@/lib/auth";
import { listDashboards } from "@/lib/dashboard";
import { fmtDate, isOverdue, stageOf } from "@/lib/dashboard-meta";
import { hasService } from "@/lib/services";

export const dynamic = "force-dynamic";

// Every project at a glance: its stage, when it's due, how far along it is and whether something waits on the client.
export default async function ProjectsPage() {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/projects")}`);
  if (!hasService(user, "projects")) redirect("/");
  const cards = listDashboards(user);
  return (
    <>
      <TopBar brand="Lasting Media" />
      <div className="content"><div className="page">
        <h1>Projects</h1>
        {cards.length === 0 && <p className="badge">{user.owner ? "No client projects yet. Projects you create under a client show up here." : "Your projects will show up here."}</p>}
        <div style={{ display: "grid", gap: 8, maxWidth: 820 }}>
          {cards.map((c) => {
            const st = stageOf(c.stage), pct = c.total ? Math.round((c.approved / c.total) * 100) : 0;
            const late = isOverdue(c.dueDate, c.stage === "delivered" ? "approved" : c.stage);
            return (
              <Link key={c.id} href={`/projects/${c.id}`} className="vrow" style={{ display: "block", padding: "14px 16px", textDecoration: "none", color: "inherit" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <strong style={{ fontSize: 14 }}>{c.name}</strong>
                  {user.owner && c.client && <span className="badge">{c.client}</span>}
                  <span className={`status-pill ${st.cls}`}>{st.label}</span>
                  {c.ready > 0 && !user.owner && <span className="pill awaiting">{c.ready} ready for your review</span>}
                  {c.ready > 0 && user.owner && <span className="pill awaiting">{c.ready} awaiting client</span>}
                  <span style={{ flex: 1 }} />
                  {c.dueDate && <span className="badge" style={late ? { color: "var(--warn)" } : undefined}>{late ? "Overdue, was due " : "Due "}{fmtDate(c.dueDate)}</span>}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10 }}>
                  <div className="bar" style={{ flex: 1, maxWidth: 260 }} aria-hidden><i style={{ width: `${pct}%` }} /></div>
                  <span className="badge">{c.total ? `${c.approved} of ${c.total} approved` : "No deliverables yet"}</span>
                  {c.next && <span className="badge">Next: {c.next.title}, {fmtDate(c.next.due)}</span>}
                </div>
              </Link>
            );
          })}
        </div>
      </div></div>
    </>
  );
}
