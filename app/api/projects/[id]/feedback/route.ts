import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { guard, json } from "@/lib/guard";
import { viewerFlags } from "@/lib/access";
import { collectFeedback, feedbackCsv } from "@/lib/feedback";
import { visible } from "@/lib/projects";
import { safeEntryName } from "@/lib/zip";

// Every comment on every asset you can open in a project, as one spreadsheet.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req);
  if ("error" in g) return g.error;
  const p = db.prepare("SELECT name FROM projects WHERE id = ?").get(id) as { name: string } | undefined;
  if (!p) return json({ error: "not found" }, 404);
  const v = visible(g.user);
  const assets = (db.prepare(`SELECT a.id, a.name FROM assets a WHERE a.project_id = ? AND ${v.sql} ORDER BY a.name COLLATE NOCASE`).all(id, ...v.args) as { id: string; name: string }[])
    .filter((a) => viewerFlags(g.user, a.id).download).slice(0, 300);
  if (!assets.length) return json({ error: "Nothing here can be exported" }, 403);
  const rows = assets.flatMap((a) => collectFeedback(g.user, a.id).versions.flatMap((ver) => ver.rows.map((r) => ({ ...r, asset: a.name }))));
  return new NextResponse(feedbackCsv(rows, true), { headers: { "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "private, no-store", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(`${safeEntryName(p.name)} - feedback.csv`)}` } });
}
