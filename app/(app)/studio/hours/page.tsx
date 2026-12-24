import Link from "next/link";
import { redirect } from "next/navigation";
import TopBar from "@/components/topbar";
import { currentUser } from "@/lib/auth";
import { studioHours } from "@/lib/studio/hours";
import { db } from "@/lib/db";
import { normDate, todayLocal } from "@/lib/studio/time";

export const dynamic = "force-dynamic";

// Studio hours for reporting. Admins only. Retainer time is counted here but never billed.
export default async function HoursPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/studio/hours")}`);
  if (!user.admin) redirect("/");
  const sp = await searchParams;
  const today = todayLocal();
  const from = (typeof sp.from === "string" && normDate(sp.from)) || `${today.slice(0, 8)}01`;
  const to = (typeof sp.to === "string" && normDate(sp.to)) || today;
  const clientList = db.prepare("SELECT id, name FROM clients WHERE internal = 0 AND archived = 0 ORDER BY lower(name)").all() as { id: string; name: string }[];
  const clientId = typeof sp.client === "string" && clientList.some((c) => c.id === sp.client) ? sp.client : "";
  const rows = from <= to ? studioHours(from, to, clientId || undefined) : [];
  const total = rows.reduce((n, r) => n + r.hours, 0);
  const sessions = rows.reduce((n, r) => n + r.sessions, 0);
  const money = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const field = { padding: "8px 10px", borderRadius: 9, border: "1px solid var(--line-2)", background: "var(--panel)", color: "inherit", fontSize: 14 } as const;
  const th = { textAlign: "left", padding: "8px 10px", fontSize: 12, fontWeight: 600, opacity: 0.7, borderBottom: "1px solid var(--line-2)" } as const;
  const td = { padding: "10px", borderBottom: "1px solid var(--line-2)", fontSize: 14 } as const;
  return (
    <>
      <TopBar brand="Lasting Media"><Link href="/studio">Studio</Link><span className="sep">/</span><span className="cur">Hours</span></TopBar>
      <div className="content"><div className="page">
        <h1 style={{ marginBottom: 2 }}>Studio hours</h1>
        <p className="badge" style={{ margin: "0 0 16px" }}>For reporting only. Nothing here is charged.</p>
        <form method="get" style={{ display: "flex", gap: 10, alignItems: "end", flexWrap: "wrap", marginBottom: 18 }}>
          <label className="field" style={{ margin: 0 }}><span>From</span><input type="date" name="from" defaultValue={from} style={field} /></label>
          <label className="field" style={{ margin: 0 }}><span>To</span><input type="date" name="to" defaultValue={to} style={field} /></label>
          <label className="field" style={{ margin: 0 }}><span>Client</span>
            <select name="client" defaultValue={clientId} style={{ ...field, paddingRight: 36 }}>
              <option value="">All clients</option>
              {clientList.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <button className="primary">Show</button>
          <a href={`/api/studio/hours?from=${from}&to=${to}${clientId ? `&client=${clientId}` : ""}`} className="btn-like">Download CSV</a>
        </form>
        {from > to && <p className="err" role="alert">The &ldquo;from&rdquo; date must be before &ldquo;to&rdquo;.</p>}
        <div style={{ display: "flex", gap: 24, margin: "0 0 14px", flexWrap: "wrap" }}>
          <div><div className="badge">Total hours</div><strong style={{ fontSize: 22 }}>{total.toFixed(1)}</strong></div>
          <div><div className="badge">Sessions</div><strong style={{ fontSize: 22 }}>{sessions}</strong></div>
        </div>
        {rows.length === 0 ? <p className="badge">No confirmed sessions in this range.</p> : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr><th style={th}>Studio</th><th style={th}>Client</th><th style={th}>Type</th><th style={th}>Sessions</th><th style={th}>Hours</th><th style={th}>Billed</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.studio}|${r.clientId ?? ""}|${r.clientName}`}>
                    <td style={td}>{r.studio}</td>
                    <td style={td}>{r.clientName}</td>
                    <td style={td}>{r.retainer ? <span className="badge">Retainer</span> : (r.clientType || <span className="badge">Not set</span>)}</td>
                    <td style={td}>{r.sessions}</td>
                    <td style={td}>{r.hours.toFixed(1)}</td>
                    <td style={td}>{r.retainer ? "Included" : money(r.billedCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div></div>
    </>
  );
}
