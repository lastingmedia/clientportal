import { db } from "../db";
import { getSetting, setSetting } from "../settings";
import * as mail from "./mail";

// Everything time-based (reminders, balance charges, unpaid-charge chasing, calendar sync, the daily summary) runs from one tick. If the
// tick silently stops, none of that happens and nobody would know, so every tick leaves a timestamp, and any admin page view checks it:
// after two silent hours the team gets one email (repeated at most every 6 hours) and a banner shows. Ported from the plugin's heartbeat.
const LAST = "studio_last_tick", BASELINE = "studio_tick_baseline", STALE_MS = 2 * 3600_000;

export const beat = () => setSetting(LAST, String(Date.now()));
export const lastTick = (): number | null => Number(getSetting(LAST)) || null;

// null when the jobs are healthy (or there is no studio to run jobs for yet); otherwise how long they have been silent.
export function tickProblem(): { silentMs: number; last: number | null } | null {
  if (!(db.prepare("SELECT 1 FROM studio_rooms LIMIT 1").get())) return null;
  const last = lastTick();
  let ref = last;
  if (!ref) { // never ticked: measure from the first time anyone looked, so a fresh install isn't flagged at once
    let base = Number(getSetting(BASELINE));
    if (!base) { base = Date.now(); setSetting(BASELINE, String(base)); }
    ref = base;
  }
  const silent = Date.now() - ref;
  return silent > STALE_MS ? { silentMs: silent, last } : null;
}

export function checkHeartbeat() {
  const p = tickProblem();
  if (p) mail.alert("jobs_stopped", "Scheduled jobs have stopped", `The studio's scheduled jobs (session reminders, balance charges, unpaid-payment reminders, calendar sync) have not run for ${Math.round(p.silentMs / 3600_000)} hours${p.last ? ` (last run ${new Date(p.last).toLocaleString()})` : " (they have never run)"}. Until they run again nobody is reminded and no balances are charged.\n\nCheck that the app's worker is running, or that the cron job calling /api/cron/digest still fires.`);
  return p;
}
