import { acquireLease, releaseLease, INSTANCE_ID } from "./lease";
import { log } from "./log";
import { processDigests } from "./notify";
import { checkStalledOnboarding } from "./onboarding";
import { abandonStaleHolds } from "./studio/bookings";
import { runBalanceSweep, runPendingRetries, runReminders } from "./studio/charges";
import { runConflictCheck } from "./studio/conflicts";
import { runDailySummary } from "./studio/closeout";
import { runReminderSweep } from "./studio/reminders";
import { beat } from "./studio/heartbeat";
import { studioPaused } from "./studio/live";
import { runCalendarSync } from "./studio/sync";

const g = globalThis as unknown as { __digestTimer?: NodeJS.Timeout };
const LEASE = "digest-worker";

// Every instance runs this timer, but only the one holding the database lease does the work, so adding
// instances (or overlapping during a rolling deploy) never duplicates a run. If the holder dies, its
// lease expires and another instance takes over within a few ticks. Row-level claims in
// processDigests() cover the remaining overlap (the cron endpoint, a run that outlives its lease).
export function startDigestWorker() {
  if (g.__digestTimer || process.env.DIGEST_WORKER === "off") return;
  const tick = Math.max(5, Number(process.env.DIGEST_TICK_SECONDS) || 60) * 1000;
  // how long a silent leader keeps the lease; failover after a crash takes about this long
  const ttl = Math.max(tick * 2, (Number(process.env.DIGEST_LEASE_SECONDS) || 120) * 1000);
  let led = false, lastStallCheck = 0;
  g.__digestTimer = setInterval(() => {
    try {
      if (!acquireLease(LEASE, ttl)) { led = false; return; }
      beat(); // proof of life for the "scheduled jobs stopped" alert
      if (!led) { led = true; log.info("digest worker: this instance is now the leader", { instance: INSTANCE_ID }); }
      // clients stuck on onboarding: looked at once an hour, and only by the leader
      if (Date.now() - lastStallCheck > 3_600_000) {
        lastStallCheck = Date.now();
        try { checkStalledOnboarding(); } catch (e) { log.error("onboarding check failed", e); }
        if (!studioPaused()) try { abandonStaleHolds(); } catch (e) { log.error("studio housekeeping failed", e); }
        if (!studioPaused()) runConflictCheck().catch((e) => log.error("engineer conflict check failed", e));
      }
      const paused = studioPaused(); // imported from the old plugin and not live yet: no charges, reminders, calendar writes or studio emails
      if (!paused) runCalendarSync().catch((e) => log.error("calendar sync failed", e));
      if (!paused) try { runReminderSweep(); } catch (e) { log.error("session reminders failed", e); }
      if (!paused) try { runDailySummary(); } catch (e) { log.error("studio daily summary failed", e); }
      // payments: charge balances that came due, retry charges that hit a system error, chase unpaid ones (all idempotent, so every tick is safe)
      if (!paused) runBalanceSweep().then(runPendingRetries).then(() => runReminders()).catch((e) => log.error("payment sweep failed", e));
      processDigests().catch((e) => log.error("digest run failed", e));
    } catch (e) {
      log.error("digest worker tick failed", e);
    }
  }, tick);
  g.__digestTimer.unref?.();
}

export async function stopDigestWorker() {
  if (g.__digestTimer) { clearInterval(g.__digestTimer); g.__digestTimer = undefined; }
  releaseLease(LEASE); // hand over immediately instead of waiting for expiry
}
