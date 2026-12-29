"use client";
import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { ManageView } from "@/lib/studio/manage";
import BookingDetailPanel from "./studio-booking-detail";
import ManageBooking from "./manage-booking";

// One booking, shown the same way on every listing: the admin studio page's layout, with Details, Move and Cancel on the row and each
// action opening inline. Admins use the studio's own panels (mode "admin"); clients use the manage view (mode "client").
const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;
export const bookingHeader = (iso: string, client: string) => {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return `${dt.toLocaleDateString("en-US", { weekday: "long" })}, ${dt.toLocaleDateString("en-US", { month: "short" })}. ${ordinal(d)}, ${y} - ${client}`;
};
export const clock = (s: string) => { const h = Number(s.slice(11, 13)); return `${h % 12 || 12}:${s.slice(14, 16)} ${h < 12 ? "AM" : "PM"}`; };

export type RowShared = {
  startAt: string; endAt: string; roomName: string; clientName: string; showTitle?: string;
  status: string; statusLabel: string; statusCls: string; // status is "confirmed", "pending", "cancelled" or "abandoned"
  priceLabel?: string; flagLabel?: string; notes?: string; extra?: ReactNode;
};
export type BookingRowProps = RowShared & { actionsBelow?: boolean } & ({ mode: "admin"; id: number } | { mode: "client"; token: string; view: ManageView });

type Open = null | "details" | "move" | "cancel";

export default function BookingRow(p: BookingRowProps) {
  const router = useRouter();
  const [open, setOpen] = useState<Open>(null);
  const [move, setMove] = useState(p.startAt.slice(0, 16).replace(" ", "T"));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const live = p.status === "confirmed" || p.status === "pending";
  const confirmed = p.status === "confirmed";
  const toggle = (what: Exclude<Open, null>) => setOpen((o) => (o === what ? null : what));

  async function reschedule(e: React.FormEvent) {
    e.preventDefault();
    if (p.mode !== "admin") return;
    setBusy(true); setErr("");
    const r = await fetch(`/api/studio/bookings/${p.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "reschedule", startAt: move.replace("T", " ") }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setErr(d.error ?? "Couldn't move it"); return; }
    setOpen(null); router.refresh();
  }

  // the buttons: on the same line (studio page), or on their own line under the details (dashboards, actionsBelow)
  const buttons = (
    <>
      <button onClick={() => toggle("details")}>Details</button>
      {confirmed && <button onClick={() => toggle("move")}>Move</button>}
      {live && <button className="danger" onClick={() => toggle("cancel")}>Cancel</button>}
    </>
  );
  return (
    <div className="vrow" style={{ display: "block", marginBottom: 0, opacity: live ? 1 : 0.6 }}>
      <h2 className="csec-name" style={{ fontSize: 15, margin: "0 0 10px" }}>{bookingHeader(p.startAt, p.clientName)}</h2>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <strong style={{ minWidth: 150 }}>{clock(p.startAt)} to {clock(p.endAt)}</strong>
        <span>{p.roomName}</span>
        <span className="badge">{p.clientName}{p.showTitle ? `, ${p.showTitle}` : ""}</span>
        <span className={`status-pill ${p.statusCls}`}>{p.statusLabel}</span>
        {!p.actionsBelow && <span style={{ flex: 1 }} />}
        {p.priceLabel && <span className="badge">{p.priceLabel}</span>}
        {p.flagLabel && <span className="status-pill s-in_review">{p.flagLabel}</span>}
        {p.extra}
        {!p.actionsBelow && buttons}
      </div>
      {p.actionsBelow && <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 8 }}>{buttons}</div>}
      {p.notes && <div className="badge" style={{ marginTop: 6, whiteSpace: "pre-wrap" }}>{p.notes}</div>}

      {open === "details" && p.mode === "admin" && <BookingDetailPanel id={p.id} startCancel={false} onClose={() => setOpen(null)} onChanged={() => router.refresh()} />}
      {open === "cancel" && p.mode === "admin" && <BookingDetailPanel id={p.id} startCancel onClose={() => setOpen(null)} onChanged={() => router.refresh()} />}
      {open === "move" && p.mode === "admin" && (
        <form onSubmit={reschedule} style={{ display: "flex", gap: 8, marginTop: 10, alignItems: "center", flexWrap: "wrap" }}>
          <span className="badge">New start</span>
          <input type="datetime-local" step={900} value={move} onChange={(e) => setMove(e.target.value)} />
          <button className="primary" disabled={busy || !move}>Move it</button>
          <button type="button" onClick={() => setOpen(null)}>Close</button>
          {err && <span className="err" role="alert">{err}</span>}
        </form>
      )}
      {open && p.mode === "client" && (
        <div style={{ marginTop: 10 }}>
          <button type="button" className="linkbtn" onClick={() => setOpen(null)}>Close</button>
          <ManageBooking token={p.token} view={p.view} initial={open === "move" ? "move" : open === "cancel" ? "cancel" : undefined} />
        </div>
      )}
    </div>
  );
}
