import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { db } from "@/lib/db";
import { accountFor, adminEmails, avatarUrl } from "@/lib/auth";
import { guard, json } from "@/lib/guard";
import { limited } from "@/lib/ratelimit";
import { log } from "@/lib/log";
import { storage } from "@/lib/storage";

const MAX_BYTES = 5 * 1024 * 1024;
const FORMATS = ["jpeg", "png", "webp", "gif"];

// Your own profile picture: cropped to a square and shrunk to 256px, so what we store is small and uniform.
export async function POST(req: Request) {
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  if (limited(`avatar:${g.user.email}`, 10, 3600_000)) return json({ error: "Too many changes. Try again later." }, 429);
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return json({ error: "Choose an image" }, 400);
  if (file.size > MAX_BYTES) return json({ error: "That image is too large (5 MB max)" }, 413);

  let out: Buffer;
  try {
    const input = Buffer.from(await file.arrayBuffer());
    const meta = await sharp(input, { limitInputPixels: 50_000_000 }).metadata(); // judged by content, not by the claimed type
    if (!meta.format || !FORMATS.includes(meta.format)) return json({ error: "Use a PNG, JPEG, WebP or GIF image" }, 415);
    out = await sharp(input, { limitInputPixels: 50_000_000, animated: false }).rotate().resize(256, 256, { fit: "cover" }).webp({ quality: 85 }).toBuffer();
  } catch {
    return json({ error: "That doesn't look like a usable image" }, 400);
  }

  let acct = accountFor(g.user.email);
  if (!acct) {
    if (!adminEmails().includes(g.user.email)) return json({ error: "forbidden" }, 403);
    db.prepare("INSERT INTO users (id, email, role) VALUES (?, ?, 'admin')").run(randomUUID(), g.user.email);
    acct = accountFor(g.user.email)!;
  }
  const name = `${randomUUID()}.webp`;
  try { await storage.put(name, out, "image/webp"); } catch (e) {
    log.error("avatar upload failed", e);
    return json({ error: "File storage is unavailable. Try again shortly." }, 503);
  }
  db.prepare("UPDATE users SET avatar = ? WHERE id = ?").run(name, acct.id);
  if (acct.avatar) await storage.remove(acct.avatar).catch(() => {});
  return json({ url: avatarUrl(acct.id, name) });
}

export async function DELETE(req: Request) {
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  const acct = accountFor(g.user.email);
  if (acct?.avatar) {
    db.prepare("UPDATE users SET avatar = NULL WHERE id = ?").run(acct.id);
    await storage.remove(acct.avatar).catch(() => {});
  }
  return json({ ok: true });
}
