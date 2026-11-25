import fs from "node:fs";
import { guard, json } from "@/lib/guard";
import { db } from "@/lib/db";
import { MAX_VIDEO_BYTES, inspectVideoHead } from "@/lib/files";
import { announceVersion, commitUpload, planUpload } from "@/lib/ingest";
import { log } from "@/lib/log";
import { storage } from "@/lib/storage";
import { CHUNK_BYTES, dropUpload, getUpload, tmpPath } from "@/lib/uploads";
import { randomUUID } from "node:crypto";

// One piece of the file, appended at the offset the server expects. Sending the same piece twice is harmless.
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const u = getUpload(id);
  if (!u || u.email !== g.user.email) return json({ error: "not found" }, 404);
  const offset = Number(new URL(req.url).searchParams.get("offset"));
  if (!Number.isInteger(offset) || offset < 0) return json({ error: "offset required" }, 400);
  if (offset !== u.received) return json({ error: "out of order", received: u.received }, 409);
  const body = Buffer.from(await req.arrayBuffer());
  if (!body.length || body.length > CHUNK_BYTES * 2) return json({ error: "bad chunk size" }, 400);
  if (u.received + body.length > u.size) return json({ error: "more data than declared" }, 400);
  fs.appendFileSync(tmpPath(id), body);
  const received = u.received + body.length;
  db.prepare("UPDATE uploads SET received = ? WHERE id = ?").run(received, id);
  return json({ received });
}

// All pieces are in: check what the file really is, store it, and record it as an asset (or a new version).
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const u = getUpload(id);
  if (!u || u.email !== g.user.email) return json({ error: "not found" }, 404);
  if (u.received !== u.size) return json({ error: "incomplete", received: u.received }, 409);
  const fail = (error: string, status: number) => { dropUpload(id); return json({ error }, status); };
  if (u.size > MAX_VIDEO_BYTES) return fail("That file is too large", 413);
  const b = await req.json().catch(() => ({}));
  const f = fs.openSync(tmpPath(id), "r");
  const head = Buffer.alloc(64);
  fs.readSync(f, head, 0, 64, 0); fs.closeSync(f);
  const info = inspectVideoHead(head);
  if (!info.ok) return fail(info.error, 415);
  const plan = planUpload({ projectId: u.project_id ?? "", folderId: u.folder_id ?? "", assetId: u.asset_id ?? "", kind: "video" });
  if ("error" in plan) return fail(plan.error, plan.status);
  const fileName = randomUUID() + info.ext;
  try {
    await storage.putFile(fileName, tmpPath(id), info.mime);
  } catch (e) {
    log.error("storage write failed", e);
    return json({ error: "File storage is unavailable. Try again shortly." }, 503); // the pieces are kept: completing again retries
  }
  const dur = Number(b.duration);
  const r = commitUpload(g.user, plan, { name: u.name, fileName, mime: info.mime, pages: null, size: u.size, duration: Number.isFinite(dur) && dur > 0 && dur < 86400 ? Math.round(dur * 100) / 100 : null });
  db.prepare("DELETE FROM uploads WHERE id = ?").run(id);
  announceVersion(g.user, plan);
  return json({ id: r.id, version: r.version, kind: "video" }, 201);
}

// Give up on an upload and free its scratch file.
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const u = getUpload(id);
  if (u && u.email === g.user.email) dropUpload(id);
  return json({ ok: true });
}
