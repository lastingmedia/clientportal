import { guard, json } from "@/lib/guard";
import * as google from "@/lib/studio/google";

// The calendars the connected Google account can write to, so a studio's calendar is picked from a list, not typed.
export async function GET(req: Request) {
  const g = await guard(req, { admin: true });
  if ("error" in g) return g.error;
  if (!google.isConnected()) return json({ connected: false, calendars: [] });
  const r = await google.api("GET", "/users/me/calendarList", undefined, { minAccessRole: "writer" });
  if (!r.ok) return json({ connected: true, error: r.error.message, calendars: [] });
  const items = (r.data.items ?? []) as { id: string; summary?: string; primary?: boolean }[];
  return json({
    connected: true,
    calendars: items.map((c) => ({ id: c.id, label: c.summary || c.id, primary: !!c.primary })),
  });
}
