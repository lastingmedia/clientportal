import { displayName } from "@/lib/names";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { appBase, guard, json } from "@/lib/guard";
import { ensureClient } from "@/lib/users";
import { invite, parseEmails, shareView, syncScopedShares } from "@/lib/shares";

export async function GET(req: Request) {
  const g = await guard(req, { owner: true });
  if ("error" in g) return g.error;
  const sp = new URL(req.url).searchParams;
  const asset = sp.get("asset"), project = sp.get("project");
  if (!asset && !project) return json({ error: "asset or project required" }, 400);
  // shares that include a given asset, or any asset of a project
  const ids = asset
    ? (db.prepare("SELECT DISTINCT share_id FROM share_assets WHERE asset_id = ?").all(asset) as { share_id: string }[])
    : (db.prepare("SELECT DISTINCT sa.share_id FROM share_assets sa JOIN assets a ON a.id = sa.asset_id WHERE a.project_id = ?").all(project) as { share_id: string }[]);
  return json(ids.map((r) => shareView(r.share_id)));
}

export async function POST(req: Request) {
  const g = await guard(req, { write: true, owner: true });
  if ("error" in g) return g.error;
  const b = await req.json().catch(() => ({}));
  const name = typeof b.name === "string" ? b.name.trim().slice(0, 175) : "";
  const assetIds: string[] = Array.isArray(b.assetIds) ? b.assetIds.filter((x: unknown) => typeof x === "string").slice(0, 100) : [];
  const emails = parseEmails(b.emails);
  // a scope pins the share to a folder or project, so files added there later are shared automatically
  const scope = b.scope && (b.scope.type === "folder" || b.scope.type === "project") && typeof b.scope.id === "string" ? (b.scope as { type: "folder" | "project"; id: string }) : null;
  if (!name || (!scope && !assetIds.length)) return json({ error: "name and at least one asset required" }, 400);
  if (scope && !db.prepare(`SELECT 1 FROM ${scope.type === "folder" ? "folders" : "projects"} WHERE id = ?`).get(scope.id)) return json({ error: "folder or project not found" }, 400);
  if (!scope) {
    const found = db.prepare(`SELECT COUNT(*) AS n FROM assets WHERE id IN (${assetIds.map(() => "?").join(",")})`).get(...assetIds) as { n: number };
    if (found.n !== new Set(assetIds).size) return json({ error: "unknown asset" }, 400);
  }

  for (const e of emails) ensureClient(e, g.user.email); // new addresses become client accounts
  const id = randomUUID();
  db.transaction(() => {
    db.prepare("INSERT INTO shares (id, name, created_by, scope_type, scope_id, allow_download, watermark, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(id, name, g.user.email, scope?.type ?? null, scope?.id ?? null, b.allowDownload === false ? 0 : 1, b.watermark === true ? 1 : 0, typeof b.expiresAt === "number" && b.expiresAt > Date.now() ? b.expiresAt : null);
    if (!scope) for (const a of new Set(assetIds)) db.prepare("INSERT INTO share_assets (share_id, asset_id) VALUES (?, ?)").run(id, a);
    for (const e of emails) db.prepare("INSERT OR IGNORE INTO share_reviewers (share_id, email) VALUES (?, ?)").run(id, e);
  })();
  if (scope) syncScopedShares();
  const base = appBase(req);
  if (base && emails.length) await invite(base, id, name, displayName(g.user.email), emails);
  return json(shareView(id), 201);
}
