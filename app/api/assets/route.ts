import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { storage } from "@/lib/storage";
import { log } from "@/lib/log";
import { guard, json } from "@/lib/guard";
import { inspectUpload } from "@/lib/files";
import { makeThumb, saveThumb } from "@/lib/thumbs";
import { listAssets, parseQuery } from "@/lib/assets";
import { announceVersion, commitUpload, planUpload } from "@/lib/ingest";

const MAX_BYTES = 25 * 1024 * 1024;

// Everyone signed in may list; results are scoped to what the caller can open, and the reviewer filter
// is honoured for owners only.
export async function GET(req: Request) {
  const g = await guard(req);
  if ("error" in g) return g.error;
  const params = Object.fromEntries(new URL(req.url).searchParams.entries());
  return json(listAssets(g.user, parseQuery(params, g.user)));
}

// Owners only: upload a new asset (v1), or a new version when assetId is supplied.
export async function POST(req: Request) {
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;

  const form = await req.formData();
  const file = form.get("file");
  const assetId = form.get("assetId");
  if (!(file instanceof File)) return json({ error: "file required" }, 400);
  if (file.size > MAX_BYTES) return json({ error: "file too large (25 MB max)" }, 413);
  const bytes = Buffer.from(await file.arrayBuffer());
  const info = await inspectUpload(bytes); // judged by content, not by the claimed type
  if (!info.ok) return json({ error: info.error }, info.status);

  const str = (k: string) => (typeof form.get(k) === "string" ? (form.get(k) as string) : "");
  const plan = planUpload({ projectId: str("projectId"), folderId: str("folderId"), assetId: typeof assetId === "string" ? assetId : "", kind: info.kind });
  if ("error" in plan) return json({ error: plan.error }, plan.status);

  const fileName = randomUUID() + info.ext;
  try {
    await storage.put(fileName, bytes, info.mime); // before any DB row: a failure here leaves nothing behind
  } catch (e) {
    log.error("storage write failed", e);
    return json({ error: "File storage is unavailable. Try again shortly." }, 503);
  }
  const { id, version: number, versionId } = commitUpload(g.user, plan, { name: file.name.slice(0, 200), fileName, mime: info.mime, pages: info.pages, size: bytes.length });

  // Images get a thumbnail right here. PDFs are rendered by pdf.js, which needs a browser, so the owner's
  // browser posts that one afterwards (see the thumbnail route). A failed thumbnail never fails the upload.
  if (info.kind === "image") {
    try {
      const t = await makeThumb(bytes);
      if (t) await saveThumb(versionId, t);
    } catch (e) {
      log.error("thumbnail failed", e);
    }
  }

  announceVersion(g.user, plan);
  return json({ id, version: number, kind: info.kind }, 201);
}
