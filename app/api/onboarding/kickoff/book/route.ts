import { db } from "@/lib/db";
import { guard, json } from "@/lib/guard";
import { clientsOfPerson } from "@/lib/clients";
import { bookKickoff, busyBetween } from "@/lib/scheduler/google";
import { addMinutes, localToUtcMs, normLocal } from "@/lib/studio/time";

// The client books their kickoff call. The event goes on the kickoff calendar with them invited, and the step is marked done.
export async function POST(req: Request) {
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  const b = (await req.json().catch(() => ({}))) as { clientId?: unknown; start?: unknown };
  const clientId = String(b.clientId ?? "");
  const mine = clientsOfPerson(g.user.email).find((c) => c.id === clientId);
  if (!mine) return json({ error: "forbidden" }, 403);
  const start = normLocal(b.start);
  if (!start) return json({ error: "Choose a time first." }, 400);
  const startMs = localToUtcMs(start);
  if (startMs < Date.now() + 86400_000) return json({ error: "Please pick a time at least a day ahead." }, 400);
  const busy = await busyBetween(startMs, startMs + 3600_000);
  if (!busy) return json({ error: "We can't check the calendar right now. Please try again shortly." }, 503);
  if (busy.some(([s, e]) => startMs < e && startMs + 3600_000 > s)) return json({ error: "That time has just been taken. Please pick another." }, 409);
  const client = db.prepare("SELECT name FROM clients WHERE id = ?").get(clientId) as { name: string };
  const r = await bookKickoff({
    start, summary: `Kickoff call: ${client.name}`, attendees: [g.user.email],
    description: `Booked from the client portal by ${g.user.email}. Times are studio time.`,
  });
  if ("error" in r) return json({ error: r.error }, 502);
  const now = Date.now();
  db.prepare(`INSERT INTO onboarding_steps (client_id, step_key, status, answers, completed_at, completed_by, updated_at) VALUES (?, 'kickoff', 'done', ?, ?, ?, ?)
    ON CONFLICT(client_id, step_key) DO UPDATE SET status = 'done', answers = excluded.answers, completed_at = excluded.completed_at, completed_by = excluded.completed_by, updated_at = excluded.updated_at`)
    .run(clientId, JSON.stringify({ booked: start, ends: addMinutes(start, 60), event: r.eventId }), now, g.user.email, now);
  return json({ ok: true, booked: start });
}
