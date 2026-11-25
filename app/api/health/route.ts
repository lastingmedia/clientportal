import { db } from "@/lib/db";
import { json } from "@/lib/guard";
import { storage } from "@/lib/storage";

// Liveness/readiness for load balancers and orchestrators. Unauthenticated and deliberately boring:
// it reports only ok/not ok, never configuration or error detail.
let storageOk = { at: 0, ok: true };

export async function GET() {
  try {
    db.prepare("SELECT 1").get();
  } catch {
    return json({ ok: false }, 503);
  }
  const ttl = (Number(process.env.HEALTH_STORAGE_CACHE_SECONDS) || 30) * 1000;
  if (Date.now() - storageOk.at > ttl) { // storage is probed at most this often, whatever the probe rate
    storageOk = { at: Date.now(), ok: await storage.ping().catch(() => false) };
  }
  return storageOk.ok ? json({ ok: true }) : json({ ok: false }, 503);
}
