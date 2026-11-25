import { guard, json } from "@/lib/guard";
import { inbox, markRead } from "@/lib/notify";

// The signed-in person's in-app notifications (the bell), newest first, with how many are unread.
export async function GET(req: Request) {
  const g = await guard(req);
  if ("error" in g) return g.error;
  return json(inbox(g.user));
}

// { ids: [1, 2] } marks those read; { all: true } marks everything read.
export async function POST(req: Request) {
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => ({}));
  if (b.all === true) markRead(g.user.email, "all");
  else if (Array.isArray(b.ids)) markRead(g.user.email, b.ids.filter((n: unknown): n is number => Number.isInteger(n)).slice(0, 200));
  else return json({ error: "ids or all required" }, 400);
  return json(inbox(g.user));
}
