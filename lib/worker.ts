import { acquireLease, releaseLease, INSTANCE_ID } from "./lease";
import { log } from "./log";
import { processDigests } from "./notify";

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
  let led = false;
  g.__digestTimer = setInterval(() => {
    try {
      if (!acquireLease(LEASE, ttl)) { led = false; return; }
      if (!led) { led = true; log.info("digest worker: this instance is now the leader", { instance: INSTANCE_ID }); }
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
