import { displayName } from "@/lib/names";
import { ensureClient } from "@/lib/users";
import { db } from "@/lib/db";
import { appBase, guard, json } from "@/lib/guard";
import { MAX_REVIEWERS, invite, parseEmails, shareView } from "@/lib/shares";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const s = shareView(id);
  if (!s) return json({ error: "not found" }, 404);
  const b = await req.json().catch(() => ({}));

  if (typeof b.enabled === "boolean") db.prepare("UPDATE shares SET enabled = ? WHERE id = ?").run(b.enabled ? 1 : 0, id);
  if (typeof b.allowDownload === "boolean") db.prepare("UPDATE shares SET allow_download = ? WHERE id = ?").run(b.allowDownload ? 1 : 0, id);
  if (typeof b.watermark === "boolean") db.prepare("UPDATE shares SET watermark = ? WHERE id = ?").run(b.watermark ? 1 : 0, id);
  if (b.expiresAt === null) db.prepare("UPDATE shares SET expires_at = NULL WHERE id = ?").run(id);
  else if (typeof b.expiresAt === "number" && b.expiresAt > Date.now()) db.prepare("UPDATE shares SET expires_at = ? WHERE id = ?").run(b.expiresAt, id);

  const remove = parseEmails(b.removeEmails);
  for (const e of remove) db.prepare("DELETE FROM share_reviewers WHERE share_id = ? AND email = ?").run(id, e);

  const add = parseEmails(b.addEmails).filter((e) => !s.reviewers.includes(e));
  if (add.length) {
    if (s.reviewers.length - remove.length + add.length > MAX_REVIEWERS) return json({ error: `At most ${MAX_REVIEWERS} reviewers per share` }, 400);
    for (const e of add) ensureClient(e, g.user.email);
    for (const e of add) db.prepare("INSERT OR IGNORE INTO share_reviewers (share_id, email) VALUES (?, ?)").run(id, e);
    const base = appBase(req);
    if (base) await invite(base, id, s.name, displayName(g.user.email), add);
  }
  return json(shareView(id));
}
