import Link from "next/link";
import TopBar from "./topbar";
import type { HomeSession, UpcomingDay } from "@/lib/team-home";
import BookingRow from "./booking-row";

export type AttentionItem = { id: number; text: string; detail: string; startAt: string };

const clock = (s: string) => { const h = Number(s.slice(11, 13)); return `${h % 12 || 12}:${s.slice(14, 16)} ${h < 12 ? "AM" : "PM"}`; };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDay = (s: string) => `${MONTHS[Number(s.slice(5, 7)) - 1]} ${Number(s.slice(8, 10))}`;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const longDay = (d: string) => { const [y, m, dd] = d.split("-").map(Number); return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]}, ${MONTHS[m - 1]} ${dd}`; };
const flagLabel = (f: string) => (f === "balance_unpaid" ? "Balance unpaid" : f === "charge_unpaid" ? "Charge unpaid" : "Awaiting payment");

export type TeamHomeProps = {
  greeting: string; firstName: string; isAdmin: boolean; todayLabel: string;
  sessions: HomeSession[];
  upcoming: UpcomingDay[];
  upcomingProblems: string[];
  attention: AttentionItem[];
  awaiting: AttentionItem[];
};

const STATUS: Record<string, { label: string; cls: string }> = { confirmed: { label: "Confirmed", cls: "s-approved" }, pending: { label: "Holding", cls: "s-in_review" }, cancelled: { label: "Cancelled", cls: "s-on_hold" } };

// The team and admin home: today's studio sessions, and what needs someone to act on it.
export default function TeamHome(p: TeamHomeProps) {
  const link = (id: number) => (p.isAdmin ? `/studio/session/${id}` : null);
  const row = { display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", padding: "12px 0", borderBottom: "1px solid var(--line-2)" } as const;
  // Links into the app open in place; a Google Calendar event opens in a new tab
  // a session that is a studio booking uses the shared row (Details, Move, Cancel inline); an event without a booking opens in Google Calendar
  const sessionRow = (s: HomeSession) => {
    if (p.isAdmin && s.bookingId) {
      const st = STATUS[s.status] ?? STATUS.confirmed;
      return (
        <BookingRow key={s.key} mode="admin" id={s.bookingId} startAt={s.startAt} endAt={s.endAt} roomName={s.roomName} clientName={s.clientName}
          actionsBelow status={s.status} statusLabel={st.label} statusCls={st.cls} priceLabel={s.priceLabel ?? undefined} flagLabel={s.paymentFlag ? flagLabel(s.paymentFlag) : undefined} />
      );
    }
    return (
      <div key={s.key}>
        {rowLink(p.isAdmin ? s.href : null, <>
          <strong style={{ minWidth: 170 }}>{s.allDay ? "All day" : <>{clock(s.startAt)} to {clock(s.endAt)}</>}</strong>
          <span style={{ flex: 1 }}>{s.clientName}</span>
          <span className="badge">{s.roomName}</span>
          {s.paymentFlag && <span className="status-pill s-in_review">{flagLabel(s.paymentFlag)}</span>}
        </>)}
      </div>
    );
  };
  const rowLink = (href: string | null, children: React.ReactNode, style: React.CSSProperties = row) => {
    const plain = { ...style, textDecoration: "none", color: "inherit" };
    if (!href) return <div style={style}>{children}</div>;
    return /^https?:\/\//.test(href)
      ? <a href={href} target="_blank" rel="noopener noreferrer" style={plain}>{children}</a>
      : <Link href={href} style={plain}>{children}</Link>;
  };
  // sessions on the same day sit together with no rule between them; the rule goes between days
  const sameDay = { ...row, borderBottom: "none", padding: "5px 0" } as const;
  return (
    <>
      <TopBar centerSearch brand="Lasting Media" />
      <div className="content">
        <div className="page">
          <h1 style={{ marginBottom: 2 }}>{p.greeting}{p.firstName ? `, ${p.firstName}` : ""}</h1>
          <p className="badge" style={{ margin: "0 0 18px" }}>{p.todayLabel}</p>

          <div className="home-grid">
          <div style={{ display: "grid", gap: 18, alignContent: "start" }}>
          <section className="csec home-panel" style={{ maxWidth: "none" }}>
            <div className="csec-head">
              <h2 className="csec-name">Today&apos;s sessions</h2><span className="spacer" />
              {p.isAdmin && <Link href="/studio/today" className="btn-like">Day view</Link>}
            </div>
            {p.sessions.length === 0 && <p className="badge" style={{ margin: 0 }}>No sessions today.</p>}
            {p.sessions.map((s) => sessionRow(s))}
          </section>

          <section className="csec home-panel" style={{ maxWidth: "none" }}>
            <div className="csec-head"><h2 className="csec-name">Upcoming sessions</h2><span className="spacer" /><span className="badge">Next 14 days, from the studio calendars</span></div>
            {p.upcomingProblems.map((m) => <p key={m} className="err" role="alert" style={{ margin: "0 0 10px" }}>{m}</p>)}
            {p.upcoming.length === 0 && p.upcomingProblems.length === 0 && <p className="badge" style={{ margin: 0 }}>No sessions booked in the next 14 days.</p>}
            {p.upcoming.map((d, i) => (
              <div key={d.date} style={{ padding: "10px 0", borderTop: i > 0 ? "1px solid var(--line-2)" : "none" }}>
                <div style={{ display: "flex", gap: 12, alignItems: "baseline", flexWrap: "wrap" }}>
                  <strong style={{ minWidth: 170 }}>{longDay(d.date)}</strong>
                </div>
                {d.sessions.map((s) => sessionRow(s))}
              </div>
            ))}
          </section>
          </div>

          <section className="csec home-panel" style={{ maxWidth: "none" }}>
            <div className="csec-head"><h2 className="csec-name">Needs attention</h2></div>
            {p.attention.length === 0 && p.awaiting.length === 0 && <p className="badge" style={{ margin: 0 }}>Nothing needs attention right now.</p>}
            {p.attention.map((a) => (
              <div key={`a${a.id}`}>
                {rowLink(link(a.id), <>
                  <strong style={{ minWidth: 170 }}>{a.text}</strong>
                  <span style={{ flex: 1 }}>{a.detail}</span>
                  <span className="status-pill s-in_review">{shortDay(a.startAt)}</span>
                </>)}
              </div>
            ))}
            {p.awaiting.map((a) => (
              <div key={`w${a.id}`}>
                {rowLink(link(a.id), <>
                  <strong style={{ minWidth: 170 }}>{a.text}</strong>
                  <span style={{ flex: 1 }}>{a.detail}</span>
                  <span className="badge">{shortDay(a.startAt)}</span>
                </>)}
              </div>
            ))}
          </section>
          </div>
        </div>
      </div>
    </>
  );
}
