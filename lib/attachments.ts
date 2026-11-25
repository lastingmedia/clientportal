import { randomUUID } from "node:crypto";
import { db } from "./db";
import { storage } from "./storage";

export const MAX_FILES = 5;
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export type CommentFile = { id: string; name: string; size: number; mime: string; image: boolean };

// Judged by content, never by the claimed type. Only raster images are ever shown inline; everything else
// (PDF included) is stored under an opaque name and served as a download.
function sniff(b: Buffer): { ext: "png" | "jpg" | "gif" | "webp" | "pdf" | "bin"; mime: string } {
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: "png", mime: "image/png" };
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", mime: "image/jpeg" };
  if (b.length > 6 && b.subarray(0, 4).toString("latin1") === "GIF8") return { ext: "gif", mime: "image/gif" };
  if (b.length > 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return { ext: "webp", mime: "image/webp" };
  if (b.length > 5 && b.subarray(0, 5).toString("latin1") === "%PDF-") return { ext: "pdf", mime: "application/pdf" };
  return { ext: "bin", mime: "application/octet-stream" };
}
const cleanFileName = (n: string) => n.replace(/[\u0000-\u001f\u007f/\\]/g, "").replace(/\s+/g, " ").trim().slice(0, 150) || "file";

export type Prepared = { id: string; key: string; name: string; mime: string; size: number; bytes: Buffer };

export async function prepare(files: File[]): Promise<Prepared[] | { error: string; status: number }> {
  if (files.length > MAX_FILES) return { error: `At most ${MAX_FILES} files per comment`, status: 400 };
  const out: Prepared[] = [];
  for (const f of files) {
    if (f.size > MAX_FILE_BYTES) return { error: `“${cleanFileName(f.name)}” is too large (25 MB max)`, status: 413 };
    if (f.size === 0) return { error: `“${cleanFileName(f.name)}” is empty`, status: 400 };
    const bytes = Buffer.from(await f.arrayBuffer());
    const t = sniff(bytes);
    const id = randomUUID();
    out.push({ id, key: `${id}.${t.ext}`, name: cleanFileName(f.name), mime: t.mime, size: bytes.length, bytes });
  }
  return out;
}

// Write the objects first; if anything fails, take back what was written so nothing is orphaned.
export async function store(list: Prepared[]) {
  const done: string[] = [];
  try {
    for (const p of list) { await storage.put(p.key, p.bytes, p.mime); done.push(p.key); }
  } catch (e) {
    await Promise.all(done.map((k) => storage.remove(k).catch(() => {})));
    throw e;
  }
}
export const discard = (list: Prepared[]) => Promise.all(list.map((p) => storage.remove(p.key).catch(() => {})));

export function link(commentId: string, list: Prepared[]) {
  const ins = db.prepare("INSERT INTO comment_files (id, comment_id, file_name, original_name, mime, size) VALUES (?,?,?,?,?,?)");
  for (const p of list) ins.run(p.id, commentId, p.key, p.name, p.mime, p.size);
}

export function filesFor(commentIds: string[]): Record<string, CommentFile[]> {
  const out: Record<string, CommentFile[]> = {};
  if (!commentIds.length) return out;
  const rows = db.prepare(`SELECT id, comment_id, original_name, mime, size FROM comment_files WHERE comment_id IN (${commentIds.map(() => "?").join(",")}) ORDER BY created_at, rowid`)
    .all(...commentIds) as { id: string; comment_id: string; original_name: string; mime: string; size: number }[];
  for (const r of rows) (out[r.comment_id] ??= []).push({ id: r.id, name: r.original_name, size: r.size, mime: r.mime, image: r.mime.startsWith("image/") });
  return out;
}
