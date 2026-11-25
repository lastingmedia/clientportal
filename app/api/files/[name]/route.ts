import path from "node:path";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { storage } from "@/lib/storage";
import { canAccessAsset } from "@/lib/auth";
import { isThumbName } from "@/lib/thumbs";
import { guard, json } from "@/lib/guard";
import { log } from "@/lib/log";

const MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".pdf": "application/pdf", ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm" };

export async function GET(req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const g = await guard(req);
  if ("error" in g) return g.error;
  // names are server-generated UUID + extension; reject anything else (no traversal)
  const thumb = isThumbName(name);
  if (!thumb && !/^[0-9a-f-]{36}\.(png|jpg|webp|gif|pdf|mp4|mov|webm)$/.test(name)) return json({ error: "not found" }, 404);
  // a thumbnail is only as visible as the asset it belongs to
  const v = db.prepare(`SELECT asset_id FROM versions WHERE ${thumb ? "thumb" : "file_name"} = ?`).get(name) as { asset_id: string } | undefined;
  if (!v || !canAccessAsset(g.user, v.asset_id)) return json({ error: "not found" }, 404);
  if (/\.(mp4|mov|webm)$/.test(name)) return serveVideo(req, name);
  let bytes: Buffer | null;
  try {
    bytes = await storage.get(name);
  } catch (e) {
    log.error("storage read failed", { file: name }, e);
    return json({ error: "File storage is unavailable. Try again shortly." }, 503);
  }
  if (!bytes) return json({ error: "not found" }, 404);
  const ext = path.extname(name);
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "Content-Type": MIME[ext],
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      // PDFs are only ever rendered by pdf.js; as a download they never open in the browser's own viewer on our origin
      ...(ext === ".pdf" ? { "Content-Disposition": "attachment" } : {}),
    },
  });
}

// Video is streamed, never loaded whole, and supports byte ranges so the player can seek.
async function serveVideo(req: Request, name: string) {
  const ext = path.extname(name);
  const total = await storage.size(name).catch(() => null);
  if (total === null) return json({ error: "not found" }, 404);
  const base = { "Content-Type": MIME[ext], "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  let start = 0, end = total - 1, partial = false;
  if (m && (m[1] || m[2])) {
    if (m[1]) { start = Number(m[1]); end = m[2] ? Math.min(Number(m[2]), total - 1) : total - 1; }
    else { start = Math.max(0, total - Number(m[2])); }
    if (start > end || start >= total) return new NextResponse(null, { status: 416, headers: { ...base, "Content-Range": `bytes */${total}` } });
    partial = true;
  }
  const stream = await storage.stream(name, partial ? { start, end } : undefined).catch(() => null);
  if (!stream) return json({ error: "not found" }, 404);
  return new NextResponse(Readable.toWeb(stream) as unknown as ReadableStream, {
    status: partial ? 206 : 200,
    headers: { ...base, "Content-Length": String(end - start + 1), ...(partial ? { "Content-Range": `bytes ${start}-${end}/${total}` } : {}) },
  });
}
