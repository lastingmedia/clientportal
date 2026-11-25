import { db } from "@/lib/db";
import { guard, json } from "@/lib/guard";
import { log } from "@/lib/log";
import { MAX_THUMB_UPLOAD, makeThumb, saveThumb } from "@/lib/thumbs";

// Owners attach a browser-rendered first-page image to a PDF or video version. The bytes are decoded and
// re-encoded server-side, so what gets stored is always our own WebP.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const number = Number(form?.get("version"));
  if (!Number.isInteger(number) || number < 1) return json({ error: "version required" }, 400);

  const v = db.prepare("SELECT id, mime, thumb FROM versions WHERE asset_id = ? AND number = ?").get(id, number) as { id: string; mime: string; thumb: string | null } | undefined;
  if (!v) return json({ error: "version not found" }, 404);
  if (v.mime.startsWith("image/")) return json({ error: "Image thumbnails are generated automatically" }, 400);

  // the browser could not render this PDF: remember that so it isn't retried on every visit
  if (form?.get("failed") === "1" && !(file instanceof File)) {
    if (v.thumb === null) db.prepare("UPDATE versions SET thumb = '' WHERE id = ?").run(v.id);
    return json({ ok: true });
  }
  if (!(file instanceof File)) return json({ error: "file required" }, 400);
  if (file.size > MAX_THUMB_UPLOAD) return json({ error: "thumbnail too large" }, 413);

  const webp = await makeThumb(Buffer.from(await file.arrayBuffer()));
  if (!webp) return json({ error: "not a readable image" }, 400);
  try {
    await saveThumb(v.id, webp);
  } catch (e) {
    log.error("storage write failed", e);
    return json({ error: "File storage is unavailable. Try again shortly." }, 503);
  }
  return json({ ok: true });
}
