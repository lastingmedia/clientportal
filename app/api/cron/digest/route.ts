import crypto from "node:crypto";
import { json } from "@/lib/guard";
import { processDigests } from "@/lib/notify";

// For hosts that don't keep a long-lived process: call this on a schedule with
// `Authorization: Bearer $CRON_SECRET`. Disabled (404) unless CRON_SECRET is set.
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return json({ error: "not found" }, 404);
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const a = Buffer.from(given), b = Buffer.from(secret);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return json({ error: "unauthorized" }, 401);
  return json(await processDigests());
}
