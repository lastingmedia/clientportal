export async function register() {
  // Only the long-lived Node server runs startup work (not the edge runtime, and not `next build`).
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NEXT_PHASE !== "phase-production-build") {
    (await import("./instrumentation-node")).startup();
  }
}
