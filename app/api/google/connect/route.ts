import { guard, json } from "@/lib/guard";
import * as google from "@/lib/studio/google";

// Starts the Google sign-in for the studio calendars. Admin only. Returns the address to send the browser to.
export async function POST(req: Request) {
  const g = await guard(req, { write: true, admin: true });
  if ("error" in g) return g.error;
  const r = google.startAuth(g.user.email);
  return "error" in r ? json({ error: r.error }, 400) : json({ url: r.url });
}
