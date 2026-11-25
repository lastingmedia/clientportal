import { db } from "@/lib/db";
import { storage } from "@/lib/storage";
import { guard, json } from "@/lib/guard";
import { log } from "@/lib/log";
import { makeThumb, saveThumb } from "@/lib/thumbs";

const BATCH = 10;

// Owners: generate thumbnails for image versions uploaded before thumbnails existed. A few per call
// so the request stays short; the caller repeats until `remaining` is 0.
export async function POST(req: Request) {
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const rows = db
    .prepare("SELECT id, file_name FROM versions WHERE thumb IS NULL AND mime LIKE 'image/%' ORDER BY rowid LIMIT ?")
    .all(BATCH) as { id: string; file_name: string }[];
  let made = 0, failed = 0, errors = 0;
  for (const r of rows) {
    let orig: Buffer | null;
    try {
      orig = await storage.get(r.file_name);
    } catch (e) {
      errors++; // storage hiccup: leave the row alone so a later run retries it
      log.warn("thumbnail backfill: could not read original", { file: r.file_name }, e);
      continue;
    }
    const t = orig && (await makeThumb(orig));
    if (t) { await saveThumb(r.id, t); made++; continue; }
    // '' means "tried and couldn't" (original missing or undecodable): never picked again,
    // so one bad file can't block the rest
    db.prepare("UPDATE versions SET thumb = '' WHERE id = ?").run(r.id);
    failed++;
  }
  const remaining = (db.prepare("SELECT COUNT(*) AS n FROM versions WHERE thumb IS NULL AND mime LIKE 'image/%'").get() as { n: number }).n;
  return json({ made, failed, errors, remaining });
}
