import path from "node:path";
import { db } from "@/lib/db";
import { storage } from "@/lib/storage";
import { guard, json } from "@/lib/guard";
import { viewerFlags } from "@/lib/access";
import { visible, folderPath } from "@/lib/projects";
import { safeEntryName, zipStream, type ZipEntry } from "@/lib/zip";

const MAX_FILES = 300;
const MAX_ZIP_BYTES = 3.5 * 1024 ** 3; // a plain zip cannot address more than 4 GB

// A zip of the newest version of each asset you may download: either a list (?ids=a,b) or a whole project
// or folder with its subfolders (?project=…&folder=…), keeping the folder structure.
export async function GET(req: Request) {
  const g = await guard(req);
  if ("error" in g) return g.error;
  const sp = new URL(req.url).searchParams;
  const v = visible(g.user);
  let rows: { id: string; name: string; folder_id: string | null; file_name: string }[];
  const cols = "a.id, a.name, a.folder_id, (SELECT ver.file_name FROM versions ver WHERE ver.asset_id = a.id ORDER BY ver.number DESC LIMIT 1) AS file_name";
  let zipName = "files";
  if (sp.get("ids")) {
    const ids = sp.get("ids")!.split(",").filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, MAX_FILES);
    if (!ids.length) return json({ error: "Nothing to download" }, 400);
    rows = db.prepare(`SELECT ${cols} FROM assets a WHERE a.id IN (${ids.map(() => "?").join(",")}) AND ${v.sql}`).all(...ids, ...v.args) as typeof rows;
  } else if (sp.get("project")) {
    const pid = sp.get("project")!, fid = sp.get("folder");
    const p = db.prepare("SELECT name FROM projects WHERE id = ?").get(pid) as { name: string } | undefined;
    if (!p) return json({ error: "not found" }, 404);
    zipName = p.name;
    if (fid) {
      const f = db.prepare("SELECT name FROM folders WHERE id = ? AND project_id = ?").get(fid, pid) as { name: string } | undefined;
      if (!f) return json({ error: "not found" }, 404);
      zipName = `${p.name} - ${f.name}`;
      rows = db.prepare(`WITH RECURSIVE t(id) AS (SELECT ? UNION ALL SELECT f.id FROM folders f JOIN t ON f.parent_id = t.id) SELECT ${cols} FROM assets a WHERE a.folder_id IN (SELECT id FROM t) AND ${v.sql}`).all(fid, ...v.args) as typeof rows;
    } else rows = db.prepare(`SELECT ${cols} FROM assets a WHERE a.project_id = ? AND ${v.sql}`).all(pid, ...v.args) as typeof rows;
    rows = rows.slice(0, MAX_FILES);
  } else return json({ error: "ids or project required" }, 400);

  rows = rows.filter((r) => r.file_name && viewerFlags(g.user, r.id).download);
  if (!rows.length) return json({ error: "Nothing here can be downloaded" }, 403);

  // folder structure inside the zip, relative to the chosen folder; names kept unique
  const rootDepth = sp.get("folder") ? folderPath(sp.get("folder")!).length - 1 : 0;
  const used = new Set<string>();
  let total = 0;
  const skipped: string[] = [];
  const entries: ZipEntry[] = [];
  for (const r of rows) {
    const dir = r.folder_id ? folderPath(r.folder_id).slice(rootDepth).map((f) => safeEntryName(f.name)).join("/") : "";
    const ext = path.extname(r.file_name);
    const base = safeEntryName(r.name).replace(new RegExp(`${ext.replace(".", "\\.")}$`, "i"), "");
    let name = `${dir ? dir + "/" : ""}${base}${ext}`, n = 2;
    while (used.has(name.toLowerCase())) name = `${dir ? dir + "/" : ""}${base} (${n++})${ext}`;
    used.add(name.toLowerCase());
    const size = (await storage.size(r.file_name).catch(() => null)) ?? 0;
    if (total + size > MAX_ZIP_BYTES) { skipped.push(name); continue; }
    total += size;
    entries.push(/\.(mp4|mov|webm)$/.test(r.file_name)
      ? { name, open: async () => { const s = await storage.stream(r.file_name); return s as AsyncIterable<Buffer> | null; } }
      : { name, read: () => storage.get(r.file_name).catch(() => null) });
  }
  if (skipped.length) {
    const note = Buffer.from(`These files were too large to fit in one zip. Download them one at a time:\r\n\r\n${skipped.join("\r\n")}\r\n`);
    entries.push({ name: "NOT INCLUDED.txt", read: async () => note });
  }
  return new Response(zipStream(entries), { headers: {
    "Content-Type": "application/zip", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(safeEntryName(zipName))}.zip`,
  } });
}
