import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { canAccessAsset } from "@/lib/auth";
import { guard, json } from "@/lib/guard";
import { recordEvent } from "@/lib/notify";
import { touchAsset } from "@/lib/projects";
import { log } from "@/lib/log";
import { discard, filesFor, link, prepare, store } from "@/lib/attachments";
import { avatarUrl } from "@/lib/auth";
import { mentionsFor, resolveMentions } from "@/lib/mentions";

// Comments are per version: ?version=<versionId>
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req);
  if ("error" in g) return g.error;
  if (!canAccessAsset(g.user, id)) return json({ error: "not found" }, 404);
  const version = new URL(req.url).searchParams.get("version");
  if (!version) return json({ error: "version required" }, 400);
  const rows = db
    .prepare(`SELECT c.id, c.parent_id, c.author, c.text, c.page, c.ts, c.x, c.y, c.w, c.h, c.shape, c.path, c.completed, c.internal, c.edited_at, c.created_at FROM comments c JOIN versions v ON v.id = c.version_id WHERE c.version_id = ? AND v.asset_id = ?${g.user.owner ? "" : " AND c.internal = 0"} ORDER BY c.created_at, c.rowid`)
    .all(version, id) as { id: string; author: string }[];
  const files = filesFor(rows.map((r) => r.id));
  const ments = mentionsFor(rows.map((r) => r.id));
  const authors = [...new Set(rows.map((r) => r.author))];
  const pics = new Map((authors.length ? db.prepare(`SELECT email, id, avatar, name FROM users WHERE email IN (${authors.map(() => "?").join(",")})`).all(...authors) as { email: string; id: string; avatar: string | null; name: string | null }[] : []).map((u) => [u.email, u]));
  return json(rows.map((r) => ({ ...r, path: (() => { try { return (r as unknown as { path: string | null }).path ? JSON.parse((r as unknown as { path: string }).path) : null; } catch { return null; } })(), files: files[r.id] ?? [], mentions: ments[r.id] ?? [], authorName: pics.get(r.author)?.name ?? null, authorAvatar: (() => { const u = pics.get(r.author); return u ? avatarUrl(u.id, u.avatar) : null; })() })));
}

const unit = (n: unknown) => typeof n === "number" && n >= 0 && n <= 1;

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  if (!canAccessAsset(g.user, id)) return json({ error: "not found" }, 404);
  // JSON for plain comments; multipart (a "data" JSON field plus "files") when files are attached
  let b: Record<string, any> = {};
  let uploads: File[] = [];
  if ((req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    if (!form) return json({ error: "bad request" }, 400);
    try { b = JSON.parse(String(form.get("data") ?? "{}")); } catch { return json({ error: "bad request" }, 400); }
    uploads = form.getAll("files").filter((f): f is File => f instanceof File);
  } else {
    b = await req.json().catch(() => ({}));
  }
  const text = typeof b.text === "string" ? b.text.trim().slice(0, 5000) : "";
  const author = g.user.email; // identity comes from the session, never from the request body
  if (!text && uploads.length === 0) return json({ error: "text or a file is required" }, 400);

  const version = db.prepare("SELECT id, mime, pages, duration FROM versions WHERE id = ? AND asset_id = ?").get(b.versionId, id) as { id: string; mime: string; pages: number | null; duration: number | null } | undefined;
  if (!version) return json({ error: "version not found" }, 404);
  const isPdf = version.mime === "application/pdf";
  const isVideo = version.mime.startsWith("video/");
  // only the team can write internal notes; a reply inside an internal thread is internal too
  if (b.internal === true && !g.user.owner) return json({ error: "forbidden" }, 403);
  let internal = b.internal === true;

  let { x, y, w, h } = b as Record<string, number | null | undefined>;
  let shapePath: string | null = null;
  if (b.parentId) {
    const parent = db.prepare("SELECT id, parent_id, internal FROM comments WHERE id = ? AND version_id = ?").get(b.parentId, b.versionId) as { parent_id: string | null; internal: number } | undefined;
    if (!parent || (parent.internal && !g.user.owner)) return json({ error: "parent not found" }, 404);
    if (parent.internal) internal = true;
    if (parent.parent_id) return json({ error: "replies cannot be nested" }, 400);
    x = y = w = h = null; // replies carry no anchor
  } else {
    // PDFs: any page-bound comment names a valid page, and a pin/rectangle always needs one.
    // Images have no pages.
    if (b.page != null) {
      if (!isPdf) return json({ error: "page is only valid for PDFs" }, 400);
      if (!Number.isInteger(b.page) || b.page < 1 || b.page > (version.pages ?? 0)) return json({ error: `page must be between 1 and ${version.pages}` }, 400);
    }
    if (isPdf && (x != null || y != null) && b.page == null) return json({ error: "page required for a pin on a PDF" }, 400);
    if ((x != null || y != null) && !(unit(x) && unit(y))) return json({ error: "anchor must be 0..1" }, 400);
    // arrows (two points) and freehand lines (many) are stored as a normalised path; the anchor is its first point
    if (b.shape != null) {
      if (b.shape !== "arrow" && b.shape !== "draw") return json({ error: "unknown shape" }, 400);
      const pts = b.path;
      const okPt = (q: unknown) => Array.isArray(q) && q.length === 2 && unit(q[0]) && unit(q[1]);
      if (!Array.isArray(pts) || !pts.every(okPt)) return json({ error: "path must be points between 0 and 1" }, 400);
      if (b.shape === "arrow" ? pts.length !== 2 : pts.length < 2 || pts.length > 300) return json({ error: b.shape === "arrow" ? "an arrow has two points" : "a drawing has 2 to 300 points" }, 400);
      if (isPdf && b.page == null) return json({ error: "page required for a drawing on a PDF" }, 400);
      x = pts[0][0]; y = pts[0][1]; w = h = null;
      shapePath = JSON.stringify(pts.map((q: number[]) => [Math.round(q[0] * 10000) / 10000, Math.round(q[1] * 10000) / 10000]));
    }
    if (w != null || h != null) {
      if (!(unit(w) && unit(h) && x! + w! <= 1 && y! + h! <= 1)) return json({ error: "rect out of bounds" }, 400);
    }
  }
  // a video comment may name the moment it is about (seconds from the start)
  let ts: number | null = null;
  if (!b.parentId && b.ts != null) {
    if (!isVideo) return json({ error: "a timecode is only valid for videos" }, 400);
    if (typeof b.ts !== "number" || !Number.isFinite(b.ts) || b.ts < 0 || b.ts > (version.duration ? version.duration + 1 : 86400)) return json({ error: "timecode out of range" }, 400);
    ts = Math.round(b.ts * 1000) / 1000;
  }
  const tagged = resolveMentions(g.user, id, b.mentions, text, internal);
  const prepared = await prepare(uploads);
  if ("error" in prepared) return json({ error: prepared.error }, prepared.status);
  try { await store(prepared); } catch (e) {
    log.error("attachment upload failed", e);
    return json({ error: "File storage is unavailable. Try again shortly." }, 503);
  }
  const cid = randomUUID();
  const page = b.parentId ? null : (b.page ?? null);
  try {
    db.transaction(() => {
      db.prepare("INSERT INTO comments (id, version_id, parent_id, author, text, page, ts, x, y, w, h, internal, shape, path) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(
        cid, b.versionId, b.parentId ?? null, author, text, page, ts, x ?? null, y ?? null, w ?? null, h ?? null, internal ? 1 : 0, shapePath ? b.shape : null, shapePath
      );
      link(cid, prepared);
      for (const m of tagged) db.prepare("INSERT INTO comment_mentions (comment_id, email, label) VALUES (?,?,?)").run(cid, m.email, m.label);
    })();
  } catch (e) {
    await discard(prepared);
    throw e;
  }
  const noteText = text || `Attached ${prepared.length} ${prepared.length === 1 ? "file" : "files"}`;
  touchAsset(id);
  try {
    if (b.parentId) recordEvent({ assetId: id, type: "reply", actor: author, commentId: cid, parentId: b.parentId, text: noteText, mentions: tagged.map((m) => m.email), internal });
    else recordEvent({ assetId: id, type: "comment", actor: author, commentId: cid, text: noteText, mentions: tagged.map((m) => m.email), internal });
  } catch (e) {
    log.error("notification failed", e); // never fail the comment because of this
  }
  return json({ id: cid }, 201);
}
