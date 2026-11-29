import { syncScopedShares } from "./shares";
import { randomUUID } from "node:crypto";
import { db } from "./db";
import type { User } from "./auth";
import { findOrCreateClient, internalClientId, setProjectClient } from "./clients";

// ---- visibility ---------------------------------------------------------------------------------
// ONE definition of "which assets may this person see", used by every listing in the app. Owners see
// everything that is not soft-deleted; reviewers only assets on a live share that names them.
const LIVE = "s.enabled = 1 AND (s.expires_at IS NULL OR s.expires_at > ?)";

export function visible(user: User, opts: { deleted?: boolean } = {}): { sql: string; args: (string | number)[] } {
  const parts: string[] = [opts.deleted ? "a.deleted_at IS NOT NULL" : "a.deleted_at IS NULL"];
  const args: (string | number)[] = [];
  if (!user.owner) {
    parts.push(`a.id IN (SELECT sa.asset_id FROM share_assets sa JOIN shares s ON s.id = sa.share_id JOIN share_reviewers r ON r.share_id = s.id WHERE r.email = ? AND ${LIVE})`);
    args.push(user.email, Date.now());
  }
  return { sql: parts.join(" AND "), args };
}

export const cleanName = (s: unknown, max = 120): string | null => {
  if (typeof s !== "string") return null;
  const n = s.replace(/\s+/g, " ").trim();
  return n.length >= 1 && n.length <= max ? n : null;
};
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export const touchAsset = (assetId: string) => {
  const now = Date.now();
  db.prepare("UPDATE assets SET updated_at = ? WHERE id = ?").run(now, assetId);
  db.prepare("UPDATE projects SET updated_at = ? WHERE id = (SELECT project_id FROM assets WHERE id = ?)").run(now, assetId);
};

// The catch-all project for uploads that don't name one (and for assets that predate projects).
export function defaultProjectId(): string {
  const d = db.prepare("SELECT id, archived FROM projects WHERE is_default = 1").get() as { id: string; archived: number } | undefined;
  if (d) {
    // something is being uploaded with no destination: bring the catch-all project back rather than hide the file
    if (d.archived) db.prepare("UPDATE projects SET archived = 0 WHERE id = ?").run(d.id);
    return d.id;
  }
  const id = randomUUID(), cid = internalClientId();
  db.prepare("INSERT INTO projects (id, name, is_default, client_id, client, updated_at) VALUES (?, 'Unsorted', 1, ?, (SELECT name FROM clients WHERE id = ?), ?)").run(id, cid, cid, Date.now());
  return id;
}

// ---- projects -----------------------------------------------------------------------------------
export type ProjectCard = {
  id: string; name: string; archived: boolean; isDefault: boolean; updatedAt: number; createdAt: string;
  assets: number; cover: string | null; reviewers: number | null; open: number; client: string | null; clientId: string | null; description: string | null;
};
export const PROJECT_SORTS = ["name", "updated", "created"] as const;
export const PROJECT_FILTERS = ["active", "archived", "all"] as const;
export type ProjectSort = (typeof PROJECT_SORTS)[number];
export type ProjectFilter = (typeof PROJECT_FILTERS)[number];

type ProjectRow = { id: string; name: string; archived: number; is_default: number; cover_asset_id: string | null; created_at: string; updated_at: number; client: string | null; client_id: string | null; description: string | null };

// An outside person sees the name of a client they belong to, never the name of any other (or the internal one).
function memberClientName(user: User, clientId: string | null): string | null {
  if (!clientId) return null;
  return (db.prepare("SELECT c.name FROM clients c JOIN client_members m ON m.client_id = c.id WHERE c.id = ? AND m.email = ? AND c.internal = 0").get(clientId, user.email) as { name: string } | undefined)?.name ?? null;
}

function card(user: User, p: ProjectRow): ProjectCard | null {
  const v = visible(user);
  const stat = db.prepare(`SELECT COUNT(*) AS n, MAX(a.updated_at) AS u FROM assets a WHERE a.project_id = ? AND ${v.sql}`).get(p.id, ...v.args) as { n: number; u: number | null };
  if (!user.owner && stat.n === 0) return null; // a reviewer never learns that a project exists unless they can see something in it
  const coverSql = `SELECT ver.thumb AS t FROM assets a JOIN versions ver ON ver.asset_id = a.id WHERE a.project_id = ? AND ${v.sql} AND ver.thumb IS NOT NULL AND ver.thumb != ''`;
  const chosen = p.cover_asset_id
    ? (db.prepare(`${coverSql} AND a.id = ? ORDER BY ver.number DESC LIMIT 1`).get(p.id, ...v.args, p.cover_asset_id) as { t: string } | undefined)
    : undefined;
  const latest = chosen ?? (db.prepare(`${coverSql} ORDER BY a.updated_at DESC, ver.number DESC LIMIT 1`).get(p.id, ...v.args) as { t: string } | undefined);
  const reviewers = user.owner
    ? (db.prepare(`SELECT COUNT(DISTINCT r.email) AS n FROM share_reviewers r JOIN shares s ON s.id = r.share_id JOIN share_assets sa ON sa.share_id = s.id JOIN assets a ON a.id = sa.asset_id WHERE a.project_id = ? AND a.deleted_at IS NULL AND ${LIVE}`).get(p.id, Date.now()) as { n: number }).n
    : null;
  // unresolved comments on the newest version of each asset: "what still needs attention here"
  const open = (db
    .prepare(`SELECT COUNT(*) AS n FROM comments c JOIN versions ver ON ver.id = c.version_id JOIN assets a ON a.id = ver.asset_id
              WHERE a.project_id = ? AND ${v.sql} AND c.parent_id IS NULL ${user.owner ? "" : "AND c.internal = 0"} AND c.completed = 0 AND ver.number = (SELECT MAX(v2.number) FROM versions v2 WHERE v2.asset_id = a.id)`)
    .get(p.id, ...v.args) as { n: number }).n;
  return {
    id: p.id, name: p.name, archived: !!p.archived, isDefault: !!p.is_default, createdAt: p.created_at,
    updatedAt: Math.max(p.updated_at, stat.u ?? 0), assets: stat.n, cover: latest?.t ?? null, reviewers, open, client: user.owner ? p.client : memberClientName(user, p.client_id), clientId: user.owner ? p.client_id : null, description: p.description,
  };
}

export function listProjects(user: User, o: { q?: string; filter?: ProjectFilter; sort?: ProjectSort; clientId?: string } = {}): ProjectCard[] {
  const where: string[] = [];
  const args: (string | number)[] = [];
  const filter = o.filter ?? "active";
  if (filter === "active") where.push("p.archived = 0");
  if (filter === "archived") where.push("p.archived = 1");
  if (o.clientId) { where.push("p.client_id = ?"); args.push(o.clientId); }
  if (o.q) { where.push("(p.name LIKE ? ESCAPE '\\' OR p.client LIKE ? ESCAPE '\\')"); args.push(`%${likeEscape(o.q)}%`, `%${likeEscape(o.q)}%`); }
  const rows = db.prepare(`SELECT * FROM projects p ${where.length ? "WHERE " + where.join(" AND ") : ""}`).all(...args) as ProjectRow[];
  const cards = rows.map((p) => card(user, p)).filter((c): c is ProjectCard => !!c);
  // the catch-all project only shows up once it actually holds something (or for an owner who has content in it)
  const shown = cards.filter((c) => !c.isDefault || c.assets > 0);
  const sort = o.sort ?? "name";
  shown.sort((a, b) => sort === "updated" ? b.updatedAt - a.updatedAt : sort === "created" ? b.createdAt.localeCompare(a.createdAt) : a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  return shown;
}

export function getProject(user: User, id: string): ProjectCard | null {
  const p = db.prepare("SELECT * FROM projects WHERE id = ?").get(id) as ProjectRow | undefined;
  return p ? card(user, p) : null;
}

// ---- folders ------------------------------------------------------------------------------------
export type FolderNode = { id: string; parentId: string | null; name: string; items: number; assets: number };

type FolderRow = { id: string; parent_id: string | null; name: string };
export function folderTree(user: User, projectId: string): FolderNode[] {
  const folders = db.prepare("SELECT id, parent_id, name FROM folders WHERE project_id = ? ORDER BY name COLLATE NOCASE").all(projectId) as FolderRow[];
  const v = visible(user);
  const assets = db.prepare(`SELECT a.folder_id AS f FROM assets a WHERE a.project_id = ? AND ${v.sql}`).all(projectId, ...v.args) as { f: string | null }[];
  const direct = new Map<string, number>();
  for (const a of assets) if (a.f) direct.set(a.f, (direct.get(a.f) ?? 0) + 1);
  const kids = new Map<string | null, FolderRow[]>();
  for (const f of folders) kids.set(f.parent_id, [...(kids.get(f.parent_id) ?? []), f]);
  const subtree = (id: string): number => (direct.get(id) ?? 0) + (kids.get(id) ?? []).reduce((n, k) => n + subtree(k.id), 0);
  const nodes: FolderNode[] = [];
  for (const f of folders) {
    const total = subtree(f.id);
    if (!user.owner && total === 0) continue; // reviewers only see folders that lead to something they can open
    nodes.push({ id: f.id, parentId: f.parent_id, name: f.name, assets: direct.get(f.id) ?? 0, items: (direct.get(f.id) ?? 0) + (kids.get(f.id) ?? []).length });
  }
  const keep = new Set(nodes.map((n) => n.id));
  return nodes.filter((n) => !n.parentId || keep.has(n.parentId));
}

export const folderPath = (folderId: string | null): { id: string; name: string }[] => {
  const out: { id: string; name: string }[] = [];
  let cur = folderId;
  for (let i = 0; cur && i < 12; i++) {
    const f = db.prepare("SELECT id, parent_id, name FROM folders WHERE id = ?").get(cur) as FolderRow | undefined;
    if (!f) break;
    out.unshift({ id: f.id, name: f.name });
    cur = f.parent_id;
  }
  return out;
};

const descendants = (tree: { id: string; parentId: string | null }[], root: string): string[] => {
  const out = [root];
  for (let i = 0; i < out.length; i++) for (const f of tree) if (f.parentId === out[i]) out.push(f.id);
  return out;
};

// ---- contents of a folder (or the project root) -------------------------------------------------
export const ASSET_SORTS = ["newest", "oldest", "name", "attention"] as const;
export type AssetSort = (typeof ASSET_SORTS)[number];
const ORDER: Record<AssetSort, string> = {
  newest: "a.updated_at DESC, a.rowid DESC",
  oldest: "a.updated_at ASC, a.rowid ASC",
  name: "a.name COLLATE NOCASE ASC, a.rowid ASC",
  attention: "CASE a.status WHEN 'changes_requested' THEN 0 WHEN 'needs_review' THEN 1 ELSE 2 END, a.updated_at DESC",
};

export type AssetCard = {
  id: string; name: string; status: string; uploader: string | null; createdAt: string; updatedAt: number;
  versions: number; thumb: string | null; mime: string; pages: number | null; duration: number | null; comments: number; open: number; size: number;
  folderId: string | null; awaiting: string | null;
};
export type FolderCard = FolderNode & { previews: string[] };

const assetCols = (owner: boolean) => `a.id, a.name, a.status, a.created_by AS uploader, a.created_at AS createdAt, a.updated_at AS updatedAt, a.folder_id AS folderId,
  COALESCE((SELECT NULLIF(TRIM(u.name), '') FROM users u WHERE u.email = a.approval_from), a.approval_from) AS awaiting,
  (SELECT COUNT(*) FROM versions v WHERE v.asset_id = a.id) AS versions,
  (SELECT v.thumb FROM versions v WHERE v.asset_id = a.id ORDER BY v.number DESC LIMIT 1) AS thumb,
  (SELECT v.mime FROM versions v WHERE v.asset_id = a.id ORDER BY v.number DESC LIMIT 1) AS mime,
  (SELECT v.pages FROM versions v WHERE v.asset_id = a.id ORDER BY v.number DESC LIMIT 1) AS pages,
  (SELECT v.duration FROM versions v WHERE v.asset_id = a.id ORDER BY v.number DESC LIMIT 1) AS duration,
  (SELECT COALESCE(SUM(v.size), 0) FROM versions v WHERE v.asset_id = a.id) AS size,
  (SELECT COUNT(*) FROM comments c WHERE c.parent_id IS NULL ${owner ? "" : "AND c.internal = 0"} AND c.version_id = (SELECT v.id FROM versions v WHERE v.asset_id = a.id ORDER BY v.number DESC LIMIT 1)) AS comments,
  (SELECT COUNT(*) FROM comments c WHERE c.parent_id IS NULL ${owner ? "" : "AND c.internal = 0"} AND c.completed = 0 AND c.version_id = (SELECT v.id FROM versions v WHERE v.asset_id = a.id ORDER BY v.number DESC LIMIT 1)) AS open`;

type RawAsset = Omit<AssetCard, "thumb"> & { thumb: string | null };
const finish = (r: RawAsset): AssetCard => ({ ...r, thumb: r.thumb || null });

export function folderContents(user: User, projectId: string, folderId: string | null, o: { q?: string; sort?: AssetSort } = {}) {
  const tree = folderTree(user, projectId);
  const q = (o.q ?? "").toLowerCase();
  const v = visible(user);

  const subs = tree.filter((f) => f.parentId === folderId && (!q || f.name.toLowerCase().includes(q)));
  const folders: FolderCard[] = subs.map((f) => {
    const ids = descendants(tree, f.id);
    const previews = (db
      .prepare(`SELECT v.thumb AS t FROM assets a JOIN versions v ON v.asset_id = a.id WHERE a.folder_id IN (${ids.map(() => "?").join(",")}) AND ${v.sql} AND v.thumb IS NOT NULL AND v.thumb != '' ORDER BY a.updated_at DESC, v.number DESC LIMIT 4`)
      .all(...ids, ...v.args) as { t: string }[]).map((r) => r.t);
    return { ...f, previews };
  });

  const where = ["a.project_id = ?", "a.folder_id IS ?", v.sql];
  const args: (string | number | null)[] = [projectId, folderId, ...v.args];
  if (q) { where.push("a.name LIKE ? ESCAPE '\\'"); args.push(`%${likeEscape(q)}%`); }
  const assets = (db.prepare(`SELECT ${assetCols(user.owner)} FROM assets a WHERE ${where.join(" AND ")} ORDER BY ${ORDER[o.sort ?? "newest"]}`).all(...args) as RawAsset[]).map(finish);
  return { folders, assets, size: assets.reduce((n, a) => n + a.size, 0) };
}

// everything an asset page needs to place itself: where it lives, and its neighbours in the same folder
export function assetContext(user: User, assetId: string) {
  const a = db.prepare("SELECT project_id, folder_id FROM assets WHERE id = ?").get(assetId) as { project_id: string; folder_id: string | null } | undefined;
  if (!a) return null;
  const project = db.prepare("SELECT id, name FROM projects WHERE id = ?").get(a.project_id) as { id: string; name: string };
  const v = visible(user);
  const sibs = db.prepare(`SELECT a.id FROM assets a WHERE a.project_id = ? AND a.folder_id IS ? AND ${v.sql} ORDER BY ${ORDER.name}`).all(a.project_id, a.folder_id, ...v.args) as { id: string }[];
  const i = sibs.findIndex((s) => s.id === assetId);
  return {
    project, folderId: a.folder_id, path: folderPath(a.folder_id),
    position: { index: i < 0 ? 0 : i + 1, total: sibs.length, prev: i > 0 ? sibs[i - 1].id : null, next: i >= 0 && i < sibs.length - 1 ? sibs[i + 1].id : null },
  };
}

export function deletedAssets(projectId: string): AssetCard[] {
  return (db.prepare(`SELECT ${assetCols(true)} FROM assets a WHERE a.project_id = ? AND a.deleted_at IS NOT NULL ORDER BY a.deleted_at DESC`).all(projectId) as RawAsset[]).map(finish);
}

// ---- search -------------------------------------------------------------------------------------
// Assets this person can see that also match an extra condition (the search page's filters). Same shape as search()'s assets.
export function assetsWhere(user: User, extraSql: string, extraArgs: (string | number)[], limit = 48) {
  const v = visible(user);
  return (db
    .prepare(`SELECT ${assetCols(user.owner)}, (SELECT name FROM projects p WHERE p.id = a.project_id) AS project, a.project_id AS projectId FROM assets a WHERE ${v.sql} AND (${extraSql}) ORDER BY a.updated_at DESC LIMIT ?`)
    .all(...v.args, ...extraArgs, limit) as (RawAsset & { project: string; projectId: string })[]).map((r) => ({ ...finish(r), project: r.project, projectId: r.projectId }));
}

export function search(user: User, q: string, limit = 8) {
  const term = `%${likeEscape(q)}%`;
  const projects = listProjects(user, { q, filter: "all", sort: "name" }).slice(0, limit);
  const v = visible(user);
  const assets = (db
    .prepare(`SELECT ${assetCols(user.owner)}, (SELECT name FROM projects p WHERE p.id = a.project_id) AS project, a.project_id AS projectId FROM assets a WHERE a.name LIKE ? ESCAPE '\\' AND ${v.sql} ORDER BY a.updated_at DESC LIMIT ?`)
    .all(term, ...v.args, limit) as (RawAsset & { project: string; projectId: string })[]).map((r) => ({ ...finish(r), project: r.project, projectId: r.projectId }));
  // what people said: comments whose words match, newest first. Team-only notes are never shown to clients.
  const hits = db.prepare(
    `SELECT c.id, c.text, c.author, c.created_at AS at, a.id AS assetId, a.name AS assetName, ver.number AS version,
            (SELECT name FROM projects p WHERE p.id = a.project_id) AS project
     FROM comments c JOIN versions ver ON ver.id = c.version_id JOIN assets a ON a.id = ver.asset_id
     WHERE c.text LIKE ? ESCAPE '\\' AND ${v.sql} ${user.owner ? "" : "AND c.internal = 0"} ORDER BY c.created_at DESC LIMIT ?`)
    .all(term, ...v.args, limit) as { id: string; text: string; author: string; at: string; assetId: string; assetName: string; version: number; project: string }[];
  const needle = q.toLowerCase();
  const comments = hits.map((h) => {
    const i = Math.max(0, h.text.toLowerCase().indexOf(needle));
    const from = Math.max(0, i - 40);
    return { ...h, author: (db.prepare("SELECT name FROM users WHERE email = ?").get(h.author) as { name: string | null } | undefined)?.name?.trim() || h.author.split("@")[0],
      text: `${from > 0 ? "…" : ""}${h.text.slice(from, from + 140).replace(/\s+/g, " ")}${from + 140 < h.text.length ? "…" : ""}` };
  });
  return { projects, assets, comments };
}

// ---- activity -----------------------------------------------------------------------------------
export type Activity = { kind: "comment" | "version"; actor: string | null; text: string; assetId: string; assetName: string; project: string; at: string };
export function recentActivity(user: User, limit = 40): Activity[] {
  const v = visible(user);
  const comments = db
    .prepare(`SELECT 'comment' AS kind, c.author AS actor, c.text AS text, a.id AS assetId, a.name AS assetName, (SELECT name FROM projects p WHERE p.id = a.project_id) AS project, c.created_at AS at
              FROM comments c JOIN versions ver ON ver.id = c.version_id JOIN assets a ON a.id = ver.asset_id WHERE ${v.sql} ${user.owner ? "" : "AND c.internal = 0"} ORDER BY c.created_at DESC LIMIT ?`)
    .all(...v.args, limit) as Activity[];
  const versions = db
    .prepare(`SELECT 'version' AS kind, a.created_by AS actor, 'uploaded v' || ver.number AS text, a.id AS assetId, a.name AS assetName, (SELECT name FROM projects p WHERE p.id = a.project_id) AS project, ver.created_at AS at
              FROM versions ver JOIN assets a ON a.id = ver.asset_id WHERE ${v.sql} ORDER BY ver.created_at DESC LIMIT ?`)
    .all(...v.args, limit) as Activity[];
  return [...comments, ...versions].sort((x, y) => y.at.localeCompare(x.at)).slice(0, limit);
}

// ---- share links of a project -------------------------------------------------------------------
export function projectShares(projectId: string) {
  const rows = db
    .prepare(`SELECT s.id, s.name, s.enabled, s.created_at AS createdAt,
              (SELECT COUNT(*) FROM share_reviewers r WHERE r.share_id = s.id) AS reviewers,
              (SELECT COUNT(*) FROM share_assets sa2 WHERE sa2.share_id = s.id) AS assets,
              (SELECT ver.thumb FROM share_assets sa3 JOIN versions ver ON ver.asset_id = sa3.asset_id WHERE sa3.share_id = s.id AND ver.thumb IS NOT NULL AND ver.thumb != '' ORDER BY ver.created_at DESC LIMIT 1) AS thumb
              FROM shares s WHERE s.name != 'Project access' AND (s.id IN (SELECT sa.share_id FROM share_assets sa JOIN assets a ON a.id = sa.asset_id WHERE a.project_id = ?)
      OR (s.scope_type = 'project' AND s.scope_id = ?) OR (s.scope_type = 'folder' AND s.scope_id IN (SELECT id FROM folders WHERE project_id = ?))) ORDER BY s.created_at DESC`)
    .all(projectId, projectId, projectId) as { id: string; name: string; enabled: number; createdAt: string; reviewers: number; assets: number; thumb: string | null }[];
  return rows.map((r) => ({ ...r, enabled: !!r.enabled }));
}

// ---- writes (owners only; the routes enforce that) ----------------------------------------------
// optional free-text details: trimmed, empty means "not set"
export { setProjectClient };
export const cleanText = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
export const CLIENT_MAX = 120, DESCRIPTION_MAX = 2000;

export function createProject(name: string, by: string, d: { client?: unknown; clientId?: unknown; description?: unknown } = {}): string | { error: string; status: number } {
  // under a client: the one named by id, or by (old-style) name, or the team's internal client
  let clientId: string;
  if (typeof d.clientId === "string" && d.clientId) {
    if (!db.prepare("SELECT 1 FROM clients WHERE id = ?").get(d.clientId)) return { error: "client not found", status: 404 };
    clientId = d.clientId;
  } else if (typeof d.client === "string" && d.client.trim()) clientId = findOrCreateClient(d.client, by);
  else clientId = internalClientId();
  const id = randomUUID();
  const label = (db.prepare("SELECT name FROM clients WHERE id = ?").get(clientId) as { name: string }).name;
  db.prepare("INSERT INTO projects (id, name, client, client_id, description, created_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(id, name, label, clientId, cleanText(d.description, DESCRIPTION_MAX), by, Date.now());
  syncScopedShares(); // nothing to add yet, but keeps the client's share definition current
  return id;
}

export const MAX_FOLDER_DEPTH = 8;
export function createFolder(projectId: string, parentId: string | null, name: string, by: string): { id: string } | { error: string; status: number } {
  if (!db.prepare("SELECT 1 FROM projects WHERE id = ?").get(projectId)) return { error: "project not found", status: 404 };
  if (parentId) {
    const p = db.prepare("SELECT project_id FROM folders WHERE id = ?").get(parentId) as { project_id: string } | undefined;
    if (!p || p.project_id !== projectId) return { error: "parent folder not found", status: 404 };
    if (folderPath(parentId).length >= MAX_FOLDER_DEPTH) return { error: "folders are nested too deeply", status: 400 };
  }
  if (db.prepare("SELECT 1 FROM folders WHERE project_id = ? AND parent_id IS ? AND lower(name) = lower(?)").get(projectId, parentId, name)) return { error: "a folder with that name already exists here", status: 409 };
  const id = randomUUID();
  db.prepare("INSERT INTO folders (id, project_id, parent_id, name, created_by) VALUES (?, ?, ?, ?, ?)").run(id, projectId, parentId, name, by);
  db.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").run(Date.now(), projectId);
  return { id };
}

export function updateFolder(id: string, patch: { name?: string; parentId?: string | null }, actor?: string): { ok: true } | { error: string; status: number } {
  const f = db.prepare("SELECT id, project_id, parent_id, name FROM folders WHERE id = ?").get(id) as { id: string; project_id: string; parent_id: string | null; name: string } | undefined;
  if (!f) return { error: "not found", status: 404 };
  const parent = patch.parentId === undefined ? f.parent_id : patch.parentId;
  const name = patch.name ?? f.name;
  if (patch.parentId !== undefined && parent !== null) {
    const target = db.prepare("SELECT project_id FROM folders WHERE id = ?").get(parent) as { project_id: string } | undefined;
    if (!target || target.project_id !== f.project_id) return { error: "destination not found", status: 404 };
    const all = db.prepare("SELECT id, parent_id AS parentId FROM folders WHERE project_id = ?").all(f.project_id) as { id: string; parentId: string | null }[];
    if (descendants(all, id).includes(parent)) return { error: "a folder cannot be moved into itself", status: 400 };
    if (folderPath(parent).length >= MAX_FOLDER_DEPTH) return { error: "folders are nested too deeply", status: 400 };
  }
  if (db.prepare("SELECT 1 FROM folders WHERE project_id = ? AND parent_id IS ? AND lower(name) = lower(?) AND id != ?").get(f.project_id, parent, name, id)) return { error: "a folder with that name already exists there", status: 409 };
  db.prepare("UPDATE folders SET name = ?, parent_id = ? WHERE id = ?").run(name, parent, id);
  syncScopedShares({ actor });
  return { ok: true };
}

export function deleteFolder(id: string): { ok: true } | { error: string; status: number } {
  if (!db.prepare("SELECT 1 FROM folders WHERE id = ?").get(id)) return { error: "not found", status: 404 };
  const hasAssets = db.prepare("SELECT 1 FROM assets WHERE folder_id = ? AND deleted_at IS NULL LIMIT 1").get(id);
  const hasFolders = db.prepare("SELECT 1 FROM folders WHERE parent_id = ? LIMIT 1").get(id);
  if (hasAssets || hasFolders) return { error: "Only empty folders can be deleted. Move or delete what is inside first.", status: 409 };
  db.prepare("DELETE FROM folders WHERE id = ?").run(id);
  return { ok: true };
}

export function moveAsset(assetId: string, dest: { projectId?: string; folderId?: string | null }, actor?: string): { ok: true } | { error: string; status: number } {
  const a = db.prepare("SELECT project_id, folder_id FROM assets WHERE id = ?").get(assetId) as { project_id: string; folder_id: string | null } | undefined;
  if (!a) return { error: "not found", status: 404 };
  const projectId = dest.projectId ?? a.project_id;
  if (!db.prepare("SELECT 1 FROM projects WHERE id = ?").get(projectId)) return { error: "project not found", status: 404 };
  let folderId = dest.folderId === undefined ? (projectId === a.project_id ? a.folder_id : null) : dest.folderId;
  if (folderId) {
    const f = db.prepare("SELECT project_id FROM folders WHERE id = ?").get(folderId) as { project_id: string } | undefined;
    if (!f || f.project_id !== projectId) return { error: "folder not found in that project", status: 404 };
  } else folderId = null;
  db.prepare("UPDATE assets SET project_id = ?, folder_id = ? WHERE id = ?").run(projectId, folderId, assetId);
  touchAsset(assetId);
  syncScopedShares({ actor });
  return { ok: true };
}
