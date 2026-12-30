// Node-only startup work. Kept in its own file so the Edge build of instrumentation.ts (compiled whenever
// middleware exists) never tries to bundle better-sqlite3 and friends.
import { assertConfig } from "./lib/config";
import { closeDb } from "./lib/db";
import { log } from "./lib/log";
import { startDigestWorker, stopDigestWorker } from "./lib/worker";
import { startSlack, stopSlack } from "./lib/slack-app";

export function startup() {
  assertConfig(); // exits in production if the configuration is unsafe or incomplete
  startDigestWorker();
  startSlack().catch((e) => log.error("Slack app did not start", e));

  // Graceful shutdown for orchestrators (docker stop, rolling deploys): hand over the worker lease so
  // another instance takes it immediately, checkpoint SQLite, then exit.
  const g = globalThis as unknown as { __shutdownHooked?: boolean };
  if (g.__shutdownHooked) return;
  g.__shutdownHooked = true;
  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    log.info(`received ${signal}, shutting down`);
    stopSlack().catch(() => {}).then(() => stopDigestWorker()).catch(() => {}).finally(() => { closeDb(); process.exit(0); });
    setTimeout(() => process.exit(0), 8000).unref(); // never hang a deploy
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}
