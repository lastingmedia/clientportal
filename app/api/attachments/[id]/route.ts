import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { storage } from "@/lib/storage";
import { canAccessAsset } from "@/lib/auth";
import { guard, json } from "@/lib/guard";
import { log } from "@/lib/log";

// A comment's attachment is exactly as visible as the asset it was posted on.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req);
  if ("error" in g) return g.error;
  const f = db.prepare(`SELECT f.file_name, f.original_name, f.mime, v.asset_id, c.internal FROM comment_files f
      JOIN comments c ON c.id = f.comment_id JOIN versions v ON v.id = c.version_id WHERE f.id = ?`)
    .get(id) as { file_name: string; original_name: string; mime: string; asset_id: string; internal: number } | undefined;
  if (!f || !canAccessAsset(g.user, f.asset_id) || (f.internal && !g.user.owner)) return json({ error: "not found" }, 404);
  let bytes: Buffer | null;
  try { bytes = await storage.get(f.file_name); } catch (e) {
    log.error("storage read failed", { file: f.file_name }, e);
    return json({ error: "File storage is unavailable. Try again shortly." }, 503);
  }
  if (!bytes) return json({ error: "not found" }, 404);
  const inline = f.mime.startsWith("image/") && new URL(req.url).searchParams.get("download") !== "1";
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "Content-Type": f.mime,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.original_name)}`,
    },
  });
}
