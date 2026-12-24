import { db } from "../db";

// Studio hours for reporting. Counts every confirmed booking that starts in the range, whatever it was billed as, so
// retainer time shows up here even though it is never charged. Hours are summed from each booking's start and end.
export type HoursRow = { clientId: string | null; clientName: string; clientType: string; retainer: boolean; studio: string; sessions: number; hours: number; billedCents: number };

// `clientId` narrows the report to one client account; omit it for every client.
export function studioHours(from: string, to: string, clientId?: string): HoursRow[] {
  const args: (string)[] = [`${from} 00:00:00`, `${to} 23:59:59`];
  if (clientId) args.push(clientId);
  const rows = db.prepare(
    `SELECT b.client_id AS clientId, b.client_name AS clientName, COALESCE(c.client_type, '') AS clientType, r.name AS studio,
            COUNT(*) AS sessions, ROUND(SUM((julianday(b.end_at) - julianday(b.start_at)) * 24), 2) AS hours, SUM(b.amount_due_cents) AS billedCents
     FROM studio_bookings b
     JOIN studio_rooms r ON r.id = b.room_id
     LEFT JOIN clients c ON c.id = b.client_id
     WHERE b.status = 'confirmed' AND b.start_at >= ? AND b.start_at < ?${clientId ? " AND b.client_id = ?" : ""}
     GROUP BY r.id, b.client_id, b.client_name
     ORDER BY r.sort_order, r.name, lower(b.client_name)`,
  ).all(...args) as { clientId: string | null; clientName: string; clientType: string; studio: string; sessions: number; hours: number; billedCents: number }[];
  return rows.map((r) => ({ ...r, retainer: r.clientType.trim().toLowerCase() === "retainer" }));
}

export const csvCell = (v: string | number | boolean) => {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function hoursCsv(rows: HoursRow[]): string {
  const head = ["Studio", "Client", "Client type", "Retainer", "Sessions", "Hours", "Billed (USD)"];
  const body = rows.map((r) => [r.studio, r.clientName, r.clientType || "Not set", r.retainer ? "Yes" : "No", r.sessions, r.hours, (r.billedCents / 100).toFixed(2)].map(csvCell).join(","));
  return [head.join(","), ...body].join("\n") + "\n";
}
