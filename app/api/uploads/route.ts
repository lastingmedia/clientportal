import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { db } from "@/lib/db";
import { MAX_VIDEO_BYTES } from "@/lib/files";
import { guard, json } from "@/lib/guard";
import { limited } from "@/lib/ratelimit";
import { CHUNK_BYTES, ensureDir, sweepUploads, tmpPath } from "@/lib/uploads";

// Start a large (video) upload. The team only. The browser then sends the file in pieces (see ./[id]).
export async function POST(req: Request) {
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  if (limited(`upload-init:${g.user.email}`, 120, 3600_000)) return json({ error: "Too many uploads. Try again shortly." }, 429);
  const b = await req.json().catch(() => ({}));
  const size = Number(b.size);
  const name = typeof b.name === "string" ? b.name.trim().slice(0, 200) : "";
  if (!name || !Number.isInteger(size) || size < 1) return json({ error: "name and size required" }, 400);
  if (size > MAX_VIDEO_BYTES) return json({ error: `That file is too large (${Math.round(MAX_VIDEO_BYTES / 1048576)} MB max)` }, 413);
  const s = (v: unknown) => (typeof v === "string" && v ? v : null);
  sweepUploads();
  ensureDir();
  const id = randomUUID();
  fs.writeFileSync(tmpPath(id), "");
  db.prepare("INSERT INTO uploads (id, email, name, size, project_id, folder_id, asset_id, created_at) VALUES (?,?,?,?,?,?,?,?)").run(id, g.user.email, name, size, s(b.projectId), s(b.folderId), s(b.assetId), Date.now());
  return json({ id, chunk: CHUNK_BYTES }, 201);
}
