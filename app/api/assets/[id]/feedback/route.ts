import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { canAccessAsset } from "@/lib/auth";
import { viewerFlags } from "@/lib/access";
import { guard, json } from "@/lib/guard";
import { collectFeedback, feedbackCsv, feedbackPdf } from "@/lib/feedback";
import { safeEntryName } from "@/lib/zip";

// All the comments on an asset, as a spreadsheet (?format=csv) or an annotated PDF (?format=pdf).
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req);
  if ("error" in g) return g.error;
  if (!canAccessAsset(g.user, id)) return json({ error: "not found" }, 404);
  if (!viewerFlags(g.user, id).download) return json({ error: "Exports are turned off for this file" }, 403);
  const format = new URL(req.url).searchParams.get("format") === "pdf" ? "pdf" : "csv";
  const name = safeEntryName((db.prepare("SELECT name FROM assets WHERE id = ?").get(id) as { name: string }).name.replace(/\.[a-z0-9]{2,4}$/i, ""));
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  if (format === "pdf") {
    const bytes = await feedbackPdf(g.user, id);
    return new NextResponse(new Uint8Array(bytes), { headers: { ...headers, "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(`${name} - feedback.pdf`)}` } });
  }
  const rows = collectFeedback(g.user, id).versions.flatMap((v) => v.rows);
  return new NextResponse(feedbackCsv(rows), { headers: { ...headers, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(`${name} - feedback.csv`)}` } });
}
