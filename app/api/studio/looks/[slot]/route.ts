import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { guard, json } from "@/lib/guard";
import { log } from "@/lib/log";
import { limited } from "@/lib/ratelimit";
import { storage } from "@/lib/storage";
import { LOOK_SLOTS, imageUrl, readLooks, writeLooks } from "@/lib/studio/looks";

export const dynamic = "force-dynamic";
const MAX_BYTES = 8 * 1024 * 1024;
const FORMATS = ["jpeg", "png", "webp", "gif"];

const slotOf = async (params: Promise<{ slot: string }>) => { const n = Number((await params).slot); return Number.isInteger(n) && n >= 0 && n < LOOK_SLOTS ? n : null; };
const view = (slot: number) => { const l = readLooks()[slot]; return { slot, label: l.label, imageUrl: l.image ? imageUrl(slot, l.image) : null }; };

// Admin only. multipart/form-data with `label` and/or `file`: saves the look's name and/or its photo (shrunk to fit 1400px, never cropped).
export async function POST(req: Request, { params }: { params: Promise<{ slot: string }> }) {
  const slot = await slotOf(params);
  const g = await guard(req, { write: true, admin: true });
  if ("error" in g) return g.error;
  if (slot === null) return json({ error: "There are three looks, numbered 0 to 2" }, 400);
  if (limited(`studio-looks:${g.user.email}`, 60, 3600_000)) return json({ error: "Too many changes. Try again later." }, 429);
  const form = await req.formData().catch(() => null);
  if (!form) return json({ error: "Bad request" }, 400);
  const looks = readLooks(), cur = looks[slot];
  const label = form.get("label");
  if (typeof label === "string") { if (label.length > 60) return json({ error: "The look's name is too long (60 characters at most)" }, 400); cur.label = label.replace(/\s+/g, " ").trim(); }
  const file = form.get("file");
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_BYTES) return json({ error: "That image is too large (8 MB max)" }, 413);
    let out: Buffer;
    try {
      const input = Buffer.from(await file.arrayBuffer());
      const meta = await sharp(input, { limitInputPixels: 60_000_000 }).metadata(); // judged by content, not by the claimed type
      if (!meta.format || !FORMATS.includes(meta.format)) return json({ error: "Use a PNG, JPEG, WebP or GIF image" }, 415);
      out = await sharp(input, { limitInputPixels: 60_000_000, animated: false }).rotate().resize(1400, 1400, { fit: "inside", withoutEnlargement: true }).webp({ quality: 84 }).toBuffer();
    } catch { return json({ error: "That doesn't look like a usable image" }, 400); }
    const name = `${randomUUID()}.webp`;
    try { await storage.put(name, out, "image/webp"); } catch (e) { log.error("studio look upload failed", e); return json({ error: "File storage is unavailable. Try again shortly." }, 503); }
    if (cur.image) await storage.remove(cur.image).catch(() => {});
    cur.image = name;
  }
  writeLooks(looks);
  return json(view(slot));
}

// Clears a look (its name and its photo).
export async function DELETE(req: Request, { params }: { params: Promise<{ slot: string }> }) {
  const slot = await slotOf(params);
  const g = await guard(req, { write: true, admin: true });
  if ("error" in g) return g.error;
  if (slot === null) return json({ error: "There are three looks, numbered 0 to 2" }, 400);
  const looks = readLooks();
  if (looks[slot].image) await storage.remove(looks[slot].image).catch(() => {});
  looks[slot] = { label: "", image: "" };
  writeLooks(looks);
  return json(view(slot));
}
