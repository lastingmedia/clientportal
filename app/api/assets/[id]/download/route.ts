import path from "node:path";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { canAccessAsset } from "@/lib/auth";
import { viewerFlags } from "@/lib/access";
import { guard, json } from "@/lib/guard";
import { storage } from "@/lib/storage";
import { log } from "@/lib/log";

// The original file of a version (default: the latest), named after the asset.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req);
  if ("error" in g) return g.error;
  if (!canAccessAsset(g.user, id)) return json({ error: "not found" }, 404);
  if (!viewerFlags(g.user, id).download) return json({ error: "Downloads are turned off for this file" }, 403);
  const n = Number(new URL(req.url).searchParams.get("version"));
  const v = (Number.isInteger(n) && n > 0
    ? db.prepare("SELECT v.file_name, v.mime, v.number, a.name FROM versions v JOIN assets a ON a.id = v.asset_id WHERE v.asset_id = ? AND v.number = ?").get(id, n)
    : db.prepare("SELECT v.file_name, v.mime, v.number, a.name FROM versions v JOIN assets a ON a.id = v.asset_id WHERE v.asset_id = ? ORDER BY v.number DESC LIMIT 1").get(id)) as
    { file_name: string; mime: string; number: number; name: string } | undefined;
  if (!v) return json({ error: "not found" }, 404);
  const ext = path.extname(v.file_name);
  const base = v.name.replace(new RegExp(`${ext.replace(".", "\\.")}$`, "i"), "");
  const filename = `${base}${v.number > 1 ? ` v${v.number}` : ""}${ext}`;
  const headers: Record<string, string> = {
    "Content-Type": v.mime, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
  };
  try {
    const size = await storage.size(v.file_name);
    const stream = size === null ? null : await storage.stream(v.file_name); // streamed: a video is never held in memory
    if (!stream) return json({ error: "not found" }, 404);
    return new NextResponse(Readable.toWeb(stream) as unknown as ReadableStream, { headers: { ...headers, "Content-Length": String(size) } });
  } catch (e) { log.error("storage read failed", e); return json({ error: "File storage is unavailable. Try again shortly." }, 503); }
}
