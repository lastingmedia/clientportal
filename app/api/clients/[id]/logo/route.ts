import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import sharp from "sharp";
import { db } from "@/lib/db";
import { clientsOfPerson, getClient } from "@/lib/clients";
import { guard, json } from "@/lib/guard";
import { limited } from "@/lib/ratelimit";
import { log } from "@/lib/log";
import { storage } from "@/lib/storage";

const MAX_BYTES = 5 * 1024 * 1024;
const FORMATS = ["jpeg", "png", "webp", "gif", "svg"];

// Whoever can open the client can see its logo.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req);
  if ("error" in g) return g.error;
  if (!getClient(g.user, id)) return json({ error: "not found" }, 404);
  const r = db.prepare("SELECT logo FROM clients WHERE id = ?").get(id) as { logo: string | null } | undefined;
  const bytes = r?.logo ? await storage.get(r.logo).catch(() => null) : null;
  if (!bytes) return json({ error: "not found" }, 404);
  return new NextResponse(new Uint8Array(bytes), { headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" } });
}

// The team uploads a client's logo. It is shrunk to fit inside 640px (never cropped, transparency kept).
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  // the team, or one of this client's own people (they upload their logo on the Brand step)
  if (!g.user.owner && !clientsOfPerson(g.user.email).some((c) => c.id === id)) return json({ error: "forbidden" }, 403);
  const c = db.prepare("SELECT logo FROM clients WHERE id = ?").get(id) as { logo: string | null } | undefined;
  if (!c) return json({ error: "not found" }, 404);
  if (limited(`logo:${g.user.email}`, 30, 3600_000)) return json({ error: "Too many changes. Try again later." }, 429);
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return json({ error: "Choose an image" }, 400);
  if (file.size > MAX_BYTES) return json({ error: "That image is too large (5 MB max)" }, 413);
  let out: Buffer;
  try {
    const input = Buffer.from(await file.arrayBuffer());
    const meta = await sharp(input, { limitInputPixels: 50_000_000 }).metadata(); // judged by content, not by the claimed type
    if (!meta.format || !FORMATS.includes(meta.format)) return json({ error: "Use a PNG, JPEG, WebP, GIF or SVG image" }, 415);
    out = await sharp(input, { limitInputPixels: 50_000_000, animated: false }).rotate().resize(640, 640, { fit: "inside", withoutEnlargement: true }).webp({ quality: 88 }).toBuffer();
  } catch {
    return json({ error: "That doesn't look like a usable image" }, 400);
  }
  const name = `${randomUUID()}.webp`;
  try { await storage.put(name, out, "image/webp"); } catch (e) {
    log.error("logo upload failed", e);
    return json({ error: "File storage is unavailable. Try again shortly." }, 503);
  }
  db.prepare("UPDATE clients SET logo = ?, updated_at = ? WHERE id = ?").run(name, Date.now(), id);
  if (c.logo) await storage.remove(c.logo).catch(() => {});
  return json({ url: getClient(g.user, id)?.logoUrl ?? null });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const c = db.prepare("SELECT logo FROM clients WHERE id = ?").get(id) as { logo: string | null } | undefined;
  if (!c) return json({ error: "not found" }, 404);
  if (c.logo) {
    db.prepare("UPDATE clients SET logo = NULL, updated_at = ? WHERE id = ?").run(Date.now(), id);
    await storage.remove(c.logo).catch(() => {});
  }
  return json({ ok: true });
}
