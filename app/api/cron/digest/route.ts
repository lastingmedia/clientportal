import crypto from "node:crypto";
import { json } from "@/lib/guard";
import { processDigests } from "@/lib/notify";
import { checkStalledOnboarding } from "@/lib/onboarding";
import { runBalanceSweep, runPendingRetries, runReminders } from "@/lib/studio/charges";
import { runConflictCheck } from "@/lib/studio/conflicts";
import { runDailySummary } from "@/lib/studio/closeout";
import { runReminderSweep } from "@/lib/studio/reminders";
import { beat } from "@/lib/studio/heartbeat";
import { studioPaused } from "@/lib/studio/live";
import { runCalendarSync } from "@/lib/studio/sync";

// For hosts that don't keep a long-lived process: call this on a schedule with
// `Authorization: Bearer $CRON_SECRET`. Disabled (404) unless CRON_SECRET is set.
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return json({ error: "not found" }, 404);
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const a = Buffer.from(given), b = Buffer.from(secret);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return json({ error: "unauthorized" }, 401);
  beat();
  // clients stuck on onboarding are noticed here too, for hosts that run this instead of the in-process worker
  const stalled = checkStalledOnboarding();
  if (studioPaused()) return json({ ...(await processDigests()), stalled, studioPaused: true });
  const payments = { balance: await runBalanceSweep(), retries: await runPendingRetries(), reminders: runReminders(), summary: runDailySummary() };
  const calendar = { ...(await runCalendarSync()), conflicts: await runConflictCheck() };
  return json({ ...(await processDigests()), stalled, payments, calendar, sessionReminders: runReminderSweep() });
}
