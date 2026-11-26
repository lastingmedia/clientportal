import { guard, json } from "@/lib/guard";
import * as google from "@/lib/studio/google";

export async function POST(req: Request) {
  const g = await guard(req, { write: true, admin: true });
  if ("error" in g) return g.error;
  google.disconnect();
  return json({ ok: true });
}
