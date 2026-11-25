import fs from "node:fs";
import path from "node:path";
import { dataDir, db } from "./db";

// Large files arrive in pieces, appended to a scratch file, and are only moved into storage when complete.
export const CHUNK_BYTES = Math.max(1, Number(process.env.UPLOAD_CHUNK_MB) || 5) * 1024 * 1024;
const dir = path.join(dataDir, "tmp-uploads");
export const tmpPath = (id: string) => path.join(dir, `${id}.part`);
export const ensureDir = () => fs.mkdirSync(dir, { recursive: true });

export type Upload = { id: string; email: string; name: string; size: number; received: number; project_id: string | null; folder_id: string | null; asset_id: string | null; created_at: number };
export const getUpload = (id: string) => db.prepare("SELECT * FROM uploads WHERE id = ?").get(id) as Upload | undefined;

// Abandoned uploads (a closed tab, a lost connection) are swept after a day.
export function sweepUploads() {
  const old = db.prepare("SELECT id FROM uploads WHERE created_at < ?").all(Date.now() - 24 * 3600_000) as { id: string }[];
  for (const o of old) dropUpload(o.id);
}
export function dropUpload(id: string) {
  db.prepare("DELETE FROM uploads WHERE id = ?").run(id);
  fs.rmSync(tmpPath(id), { force: true });
}
