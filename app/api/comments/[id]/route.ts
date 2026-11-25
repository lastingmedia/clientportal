import { db } from "@/lib/db";
import { assetIdForVersion, canAccessAsset } from "@/lib/auth";
import { guard, json } from "@/lib/guard";
import { recordEvent } from "@/lib/notify";
import { touchAsset } from "@/lib/projects";
import { log } from "@/lib/log";
import { storage } from "@/lib/storage";

function load(id: string) {
  return db.prepare("SELECT version_id, author, text, completed, internal FROM comments WHERE id = ?").get(id) as { version_id: string; author: string; text: string; completed: number; internal: number } | undefined;
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  const c = load(id);
  const assetId = c && assetIdForVersion(c.version_id);
  if (!c || !assetId || !canAccessAsset(g.user, assetId) || (c.internal && !g.user.owner)) return json({ error: "not found" }, 404);
  const b = await req.json().catch(() => ({}));
  // editing the words: only the person who wrote it
  if (typeof b.text === "string") {
    if (c.author !== g.user.email) return json({ error: "You can only edit your own comments" }, 403);
    const text = b.text.trim().slice(0, 5000);
    const hasFiles = !!db.prepare("SELECT 1 FROM comment_files WHERE comment_id = ?").get(id);
    if (!text && !hasFiles) return json({ error: "A comment can't be empty" }, 400);
    if (text !== c.text) {
      db.prepare("UPDATE comments SET text = ?, edited_at = ? WHERE id = ?").run(text, Date.now(), id);
      // tags whose @name is no longer in the text stop being highlighted
      for (const m of db.prepare("SELECT email, label FROM comment_mentions WHERE comment_id = ?").all(id) as { email: string; label: string }[]) {
        if (!text.includes(`@${m.label}`)) db.prepare("DELETE FROM comment_mentions WHERE comment_id = ? AND email = ?").run(id, m.email);
      }
      touchAsset(assetId);
    }
    return json({ ok: true, text });
  }
  const completed = b.completed;
  if (typeof completed !== "boolean") return json({ error: "text or completed required" }, 400);
  db.prepare("UPDATE comments SET completed = ? WHERE id = ?").run(completed ? 1 : 0, id);
  if (!!c.completed !== completed) {
    touchAsset(assetId);
    try {
      recordEvent({ assetId, type: completed ? "resolved" : "reopened", actor: g.user.email, commentId: id, author: c.author, text: c.text || "(attachment)" });
    } catch (e) {
      log.error("notification failed", e); // never fail the action because of this
    }
  }
  return json({ ok: true });
}

// Owners can delete any comment; reviewers only their own.
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true });
  if ("error" in g) return g.error;
  const c = load(id);
  const assetId = c && assetIdForVersion(c.version_id);
  if (!c || !assetId || !canAccessAsset(g.user, assetId) || (c.internal && !g.user.owner)) return json({ error: "not found" }, 404);
  if (!g.user.owner && c.author !== g.user.email) return json({ error: "forbidden" }, 403);
  // remember the attached files (of the comment and its replies) so the stored objects can be removed too
  const files = db.prepare("SELECT file_name FROM comment_files WHERE comment_id = ? OR comment_id IN (SELECT id FROM comments WHERE parent_id = ?)").all(id, id) as { file_name: string }[];
  db.prepare("DELETE FROM comments WHERE id = ?").run(id);
  touchAsset(assetId);
  await Promise.all(files.map((f) => storage.remove(f.file_name).catch((e) => log.error("attachment cleanup failed", e))));
  return json({ ok: true });
}
