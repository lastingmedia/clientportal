"use client";
import { useState } from "react";

export type CalSession = { id: number; day: string; time: string; room: string };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n: number) => String(n).padStart(2, "0");

// A month view of your sessions. Each day with a session shows it; tap a session to see the time.
export default function SessionCalendar({ sessions, today }: { sessions: CalSession[]; today: string }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [open, setOpen] = useState<number | null>(null);
  const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7));
  const first = new Date(y, m - 1, 1).getDay();
  const days = new Date(y, m, 0).getDate();
  const cells: (string | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => `${month}-${pad(i + 1)}`)];
  const shift = (by: number) => { const d = new Date(y, m - 1 + by, 1); setMonth(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`); };
  const picked = sessions.find((s) => s.id === open);
  return (
    <section className="csec home-panel" style={{ maxWidth: 720 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
        <button onClick={() => shift(-1)} aria-label="Previous month">‹</button>
        <strong>{MONTHS[m - 1]} {y}</strong>
        <button onClick={() => shift(1)} aria-label="Next month">›</button>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: 4, textAlign: "center" }}>
        {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => <span key={d} className="badge" style={{ fontSize: 12 }}>{d}</span>)}
        {cells.map((d, i) => {
          if (!d) return <span key={`b${i}`} />;
          const today_ = sessions.filter((s) => s.day === d);
          return (
            <div key={d} style={{ minHeight: 56, borderRadius: 8, padding: 4, background: today_.length ? "var(--panel-2)" : "transparent", border: d === today ? "1px solid var(--line-2)" : "1px solid transparent" }}>
              <div className="badge" style={{ margin: 0, fontSize: 12 }}>{Number(d.slice(8, 10))}</div>
              {today_.map((s) => (
                <button key={s.id} onClick={() => setOpen(s.id)} style={{ display: "block", width: "100%", marginTop: 3, padding: "2px 4px", fontSize: 11, borderRadius: 6, background: "var(--accent)", color: "var(--on-accent)", border: 0 }}>{s.time}</button>
              ))}
            </div>
          );
        })}
      </div>
      {picked && (
        <div className="badge" style={{ marginTop: 12 }} role="status">{picked.day} at {picked.time}, {picked.room}. <button className="linkbtn" onClick={() => setOpen(null)}>Close</button></div>
      )}
    </section>
  );
}
