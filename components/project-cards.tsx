import Link from "next/link";
import { fmtDate, isOverdue, stageOf } from "@/lib/dashboard-meta";
import type { Card } from "@/lib/dashboard";

// One row per project: its stage, when it's due, how far along it is, and what's next. Used on the Projects page and on a client's home page.
export default function ProjectCards({ cards, owner }: { cards: Card[]; owner: boolean }) {
  return (
    <div style={{ display: "grid", gap: 8, maxWidth: 820 }}>
      {cards.map((c) => {
        const st = stageOf(c.stage), pct = c.total ? Math.round((c.approved / c.total) * 100) : 0;
        const late = isOverdue(c.dueDate, c.stage === "delivered" ? "approved" : c.stage);
        return (
          <Link key={c.id} href={`/projects/${c.id}`} className="vrow" aria-label={`${c.name}, ${st.label}${c.total ? `, ${c.approved} of ${c.total} deliverables approved` : ", no deliverables yet"}`} style={{ display: "block", padding: "14px 16px", textDecoration: "none", color: "inherit" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <strong style={{ fontSize: 14 }}>{c.name}</strong>
              {owner && c.client && <span className="badge">{c.client}</span>}
              <span className={`status-pill ${st.cls}`}>{st.label}</span>
              {c.ready > 0 && !owner && <span className="pill awaiting">{c.ready} ready for your review</span>}
              {c.ready > 0 && owner && <span className="pill awaiting">{c.ready} awaiting client</span>}
              <span style={{ flex: 1 }} />
              {c.dueDate && <span className="badge" style={late ? { color: "var(--warn)" } : undefined}>{late ? "Overdue, was due " : "Due "}{fmtDate(c.dueDate)}</span>}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10 }}>
              <div className="bar" role="progressbar" aria-label={`${c.name} deliverables approved`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} style={{ flex: 1, maxWidth: 260 }}><i aria-hidden style={{ width: `${pct}%` }} /></div>
              <span className="badge">{c.total ? `${c.approved} of ${c.total} approved` : "No deliverables yet"}</span>
              {c.next && <span className="badge">Next: {c.next.title}, {fmtDate(c.next.due)}</span>}
            </div>
          </Link>
        );
      })}
    </div>
  );
}
