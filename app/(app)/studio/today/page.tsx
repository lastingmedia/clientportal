import Link from "next/link";
import { redirect } from "next/navigation";
import TopBar from "@/components/topbar";
import { currentUser } from "@/lib/auth";
import { engineerFor, studioRole } from "@/lib/studio/access";
import { sessionsOn } from "@/lib/studio/closeout";
import { dollars } from "@/lib/studio/pricing";
import { addDays, normDate, todayLocal } from "@/lib/studio/time";

export const dynamic = "force-dynamic";
const clock = (s: string) => { const h = Number(s.slice(11, 13)); return `${h % 12 || 12}:${s.slice(14, 16)} ${h < 12 ? "AM" : "PM"}`; };
const long = (d: string) => new Date(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });

// The day's sessions, built for a phone in the studio. An engineer sees only the sessions assigned to them; an admin sees all.
export default async function TodayPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/studio/today")}`);
  const role = studioRole(user);
  if (!role) redirect("/");
  const raw = (await searchParams).date;
  const today = todayLocal(), date = (typeof raw === "string" && normDate(raw)) || today;
  const sessions = sessionsOn(date, role === "admin" ? null : engineerFor(user.email)!.id);
  const nav = { padding: "8px 14px", borderRadius: 9, background: "var(--panel)", textDecoration: "none", color: "inherit", fontSize: 13 } as const;
  return (
    <>
      <TopBar>{role === "admin" && <><Link href="/studio">Studio</Link><span className="sep">/</span></>}<span className="cur">Sessions</span></TopBar>
      <div className="content"><div className="page">
        <h1 style={{ marginBottom: 2 }}>{date === today ? "Today" : long(date).split(",")[0]}</h1>
        <p className="badge" style={{ margin: "0 0 14px" }}>{long(date)}{role === "engineer" ? ", your sessions" : ""}</p>
        <div style={{ display: "flex", gap: 8, margin: "0 0 18px", flexWrap: "wrap" }}>
          <Link href={`/studio/today?date=${addDays(date, -1)}`} style={nav}>&larr; Previous day</Link>
          {date !== today && <Link href="/studio/today" style={nav}>Today</Link>}
          <Link href={`/studio/today?date=${addDays(date, 1)}`} style={nav}>Next day &rarr;</Link>
        </div>
        {sessions.length === 0 && <p className="badge">No sessions on this day.</p>}
        <div style={{ display: "grid", gap: 10, maxWidth: 640 }}>
          {sessions.map((s) => (
            <Link key={s.id} href={`/studio/session/${s.id}`} className="vrow" style={{ display: "block", padding: "14px 16px", marginBottom: 0, textDecoration: "none", color: "inherit" }}>
              <div style={{ fontWeight: 600 }}>{clock(s.startAt)} to {clock(s.endAt)}</div>
              <div style={{ fontSize: 15, margin: "2px 0" }}>{s.clientName}{s.showTitle ? <span className="badge">, {s.showTitle}</span> : null}</div>
              <div className="badge">{s.roomName}{s.engineerName ? `, ${s.engineerName}` : ""}{s.extraCents ? `, ${dollars(s.extraCents)} extra charged` : ""}</div>
              {s.paymentFlag && <span className="status-pill s-in_review" style={{ marginTop: 6, display: "inline-block" }}>{s.paymentFlag === "balance_unpaid" ? "Balance unpaid" : "Charge unpaid"}</span>}
            </Link>
          ))}
        </div>
      </div></div>
    </>
  );
}
