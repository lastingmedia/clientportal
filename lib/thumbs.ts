import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { db } from "./db";
import { storage } from "./storage";

export const THUMB_SIZE = 480; // longest edge, px
export const MAX_THUMB_UPLOAD = 2 * 1024 * 1024; // a browser-rendered PDF page, before re-encoding

// Decode, orient, shrink and re-encode. Anything we store is our own encoding, never the input bytes,
// and a file that can't be decoded is rejected rather than kept.
export async function makeThumb(input: Buffer): Promise<Buffer | null> {
  try {
    return await sharp(input, { limitInputPixels: 100_000_000, animated: false })
      .rotate() // honour EXIF orientation
      .resize({ width: THUMB_SIZE, height: THUMB_SIZE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer();
  } catch {
    return null;
  }
}

export const isThumbName = (name: string) => /^[0-9a-f-]{36}\.thumb\.webp$/.test(name);

// Attach a thumbnail to a version, replacing (and deleting) any previous one.
export async function saveThumb(versionId: string, webp: Buffer): Promise<string> {
  const name = `${randomUUID()}.thumb.webp`;
  await storage.put(name, webp, "image/webp"); // the file exists before any row points at it
  const old = db.prepare("SELECT thumb FROM versions WHERE id = ?").get(versionId) as { thumb: string | null } | undefined;
  db.prepare("UPDATE versions SET thumb = ? WHERE id = ?").run(name, versionId);
  if (old?.thumb && isThumbName(old.thumb)) await storage.remove(old.thumb).catch(() => {}); // an orphan is harmless; a failed upload isn't
  return name;
}
